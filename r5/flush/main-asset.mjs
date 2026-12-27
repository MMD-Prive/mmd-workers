// In-memory projection of the media register. The source from Flush remains a
// private object in both worlds. A role can never override a missing release.
const single=(ids,id)=>Array.isArray(ids)&&ids.length===1&&ids[0]===id;
const main=row=>String(row?.fields?.asset_role||'').trim().toLowerCase()==='profile_main';
const mediaId=(b,choice)=>choice===b.original?b.originMedia:choice;
export function chosenRow(b,choice){
  const rows=b?.assets;
  if(!Array.isArray(rows)||!rows.length||!choice||!b.recordId||!b.entry?.main)return null;
  const mains=rows.filter(main);
  if(mains.length!==1||mains[0].fields.asset_role!=='profile_main'||
    mains[0].fields.media_id!==mediaId(b,b.entry.main))return null;
  if(rows.some(row=>!row?.id||!single(row.fields?.Model,b.recordId)||!row.fields.media_id)||
    new Set(rows.map(r=>r.id)).size!==rows.length||
    new Set(rows.map(r=>r.fields.media_id)).size!==rows.length)return null;
  const row=rows.find(r=>r.fields.media_id===mediaId(b,choice));
  const f=row?.fields,proof=b.approvals.get(choice);
  if(!f||!proof||proof.rowId!==row.id||proof.customerApproved!==true||
    proof.side!==b.entry.side||proof.modelId!==b.recordId||proof.mediaId!==choice||
    !proof.object||f.private_original_key!==proof.object.key||f.file_type!==proof.object.contentType||
    f.file_size_bytes!==proof.object.size||proof.object.sha256!==proof.sha256||
    !['approved','published'].includes(f.review_status)||f.file_type!=='image/png')return null;
  if(choice===b.original||b.entry.side==='sigil'){
    if(f.media_type!=='private_gallery'||f.private_safe!==true||f.public_safe===true||
       !['private','private_candidate'].includes(f.media_visibility)||!proof.requestId||
       !single(f['MMD — Model Review Requests'],proof.requestId))return null;
  }else if(b.entry.side!=='public'||f.public_safe!==true||f.private_safe===true||
     !['profile_photo','public_gallery'].includes(f.media_type)||f.media_visibility!=='public_candidate')return null;
  return row;
}
// No asynchronous boundary between revalidation and committing both role and
// revision. This is an in-memory operation, not a multi-row Airtable transaction.
export function commitSelection(b,candidate){
  if(candidate.revision!==b.entry.revision+1)return 409;
  return projectSelection(b,candidate);
}

// Anchor a selection to the exact approved asset. Its role is projected from
// the selected row and can change without creating a new approval.
export function exactAssetLinks(b){
  const links=b?.record?.fields?.['MMD — Model Media Assets'];
  return Array.isArray(links) && Array.isArray(b.assets) && links.length===b.assets.length &&
    new Set(links).size===links.length && b.assets.every(asset=>links.includes(asset.id));
}

export function selectionAssetPin(b,choice){
  const row=chosenRow(b,choice),proof=b?.approvals.get(choice);
  if(!row || !proof || !single(row.fields['MMD — Model Review Requests'],proof.requestId) || !exactAssetLinks(b))return null;
  const {asset_role:_,...fields}=row.fields;
  return {id:row.id,fields,proof};
}

export function projectSelection(b,candidate){
  if(!Number.isSafeInteger(candidate.revision)||candidate.revision<b.entry.revision)return 409;
  const old=chosenRow(b,b.entry.main),next=chosenRow(b,candidate.main);
  if(!old||!next)return 422;
  if(old!==next){
    old.fields.asset_role=old.fields.media_type==='profile_photo'?'profile_candidate':'gallery_candidate';
    next.fields.asset_role='profile_main';
  }
  Object.assign(b.entry,{main:candidate.main,groups:[...candidate.groups],revision:candidate.revision});
  return 200;
}
