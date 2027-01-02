import { searchApprovedDriveModelCandidates, resolveApprovedDrivePrivateWork } from "./unified-model-drive-link.js";

const valid = item => item && ["private", "exclusive"].includes(item.lane) &&
  /^[A-Za-z0-9_-]{10,180}$/.test(item.drive_folder_id);
const reply = (data, status=200) => Response.json(data, {status, headers:{"Cache-Control":"private, no-store"}});
const stop = (error, status=409) => reply({ok:false,error},status);

// Called inside the application review coordinator, after same-origin and Owner checks.
export async function reviewDrive(env, body, applicationId, helpers) {
  const {find, fields:F, lookup, patch, appendNote} = helpers;
  const app = await find(env, applicationId);
  const readyId = a => {
    const f = a?.fields, ids = f?.[F.canonicalModel];
    if (f?.[F.applicationType] !== "private_model" || f[F.reviewStatus] !== "accepted" ||
        f[F.handoffStatus] !== "ready" || !Array.isArray(ids) || ids.length !== 1 ||
        !/^rec[A-Za-z0-9]{14,24}$/.test(ids[0])) return null;
    return ids[0];
  };
  const model = readyId(app);
  const free = a => a?.fields?.[F.applicationType] === "private_model" &&
    !a.fields[F.canonicalModel]?.length && !["linked","ready"].includes(a.fields[F.handoffStatus]) &&
    !["accepted","rejected"].includes(a.fields[F.reviewStatus]);
  if (!model && !free(app)) return stop("ใบสมัครไม่พร้อมจับคู่ กรุณาเปิดใหม่");
  if (body.decision === "search_private_drive") {
    const q = String(body.query || "").trim();
    if (q.length < 2 || q.length > 100) return stop("ระบุชื่อ 2–100 ตัวอักษร",400);
    if (model && !await helpers.readModel(env,model)) return stop("โปรไฟล์ไม่พร้อมหรือผูก LINE แล้ว");
    const result = await searchApprovedDriveModelCandidates(env,q,"private");
    if (!result.ok) return stop("ค้นหา Drive ไม่สำเร็จ",503);
    return reply({ok:true,model,items:result.items.filter(valid).slice(0,12).map(item=>({
      id:item.drive_folder_id, name:item.folder_name, lane:item.lane, path:item.folder_path, priority:item.drive_priority
    }))});
  }
  if (body.decision !== "match_private_drive" || body.confirm !== true ||
      typeof body.folder !== "string" || !/^[A-Za-z0-9_-]{10,180}$/.test(body.folder))
    return stop("กรุณายืนยันโฟลเดอร์",400);
  const {ok,folder} = await resolveApprovedDrivePrivateWork(env,body.folder);
  if (!ok || !valid(folder) || folder.drive_folder_id !== body.folder ||
      !folder.folder_name || folder.folder_name !== body.name) return stop("โฟลเดอร์เปลี่ยนไป กรุณาค้นหาใหม่");
  if ((body.model ?? null) !== model || (body.path != null && folder.folder_path !== body.path))
    return stop("โปรไฟล์หรือเส้นทางเปลี่ยนไป กรุณาค้นหาใหม่");
  if (model) {
    // An activation can already refer to this specific record. Never repoint it.
    const key = folder.lane + ":drive:" + body.folder;
    if (!folder.folder_path || folder.folder_path !== body.path || folder.folder_scope_key !== key)
      return stop("กรุณาค้นหาและตรวจเส้นทางอีกครั้ง");
    const current = await find(env,applicationId);
    if (readyId(current) !== model || current.id !== app.id || !await helpers.readModel(env,model))
      return stop("ใบสมัครหรือโปรไฟล์เปลี่ยนไป กรุณาเปิดใหม่");
    const rows = await lookup(env,body.folder,model);
    if (rows.length !== 1 || rows[0].id !== model || !rows[0].fields)
      return stop("โฟลเดอร์อาจผูกกับโปรไฟล์อื่น กรุณาตรวจสอบ");
    const f = rows[0].fields;
    if (f.drive_folder_id === body.folder && f.folder_scope_key === key)
      return reply({ok:true,matched:true,unchanged:true});
    if (f.drive_folder_id || f.folder_scope_key || f.drive_folder_url || f.source_folder || f.folder_name ||
        String(f.unique_key || "").startsWith("drive:")) return stop("โปรไฟล์มีข้อมูล Drive อยู่แล้ว ไม่ได้เขียนทับ");
    const saved = await helpers.attach(env,model,{
      drive_folder_id:body.folder, folder_scope_key:key, folder_name:folder.folder_name,
      source_folder:folder.folder_path, drive_folder_url:"https://drive.google.com/drive/folders/"+body.folder,
    });
    return saved ? reply({ok:true,matched:true}) : stop("ตรวจผลบันทึกไม่ได้ กรุณาเปิดใหม่",503);
  }
  const records = await lookup(env,body.folder);
  if (!records.length) return stop("พบโฟลเดอร์ แต่ยังไม่มีโปรไฟล์ MMD MODEL ที่ตรงกัน");
  if (records.length !== 1 || records[0].fields?.drive_folder_id !== body.folder ||
      !/^rec[A-Za-z0-9]{14,24}$/.test(records[0].id)) return stop("พบข้อมูลซ้ำหรือไม่ตรงกัน ยังไม่ได้จับคู่");
  const fresh = await find(env,applicationId);
  if (!free(fresh) || fresh.id !== app.id) return stop("ใบสมัครเปลี่ยนไป กรุณาเปิดใหม่");
  await patch(env,app.id,{[F.canonicalModel]:[records[0].id],
    [F.notes]:appendNote(fresh.fields[F.notes],"Owner matched existing Drive model "+records[0].id)});
  return reply({ok:true,matched:true});
}
