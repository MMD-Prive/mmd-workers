// Apply only to the owner diagnostic in QA v492. Use the reader's bounded
// registry path if the combined care assessment cannot return a status.
export function patchHiright(source) {
  const anchor="   const result=await reader.isolatedStatus(line,premium,mode);";
  if(source.split(anchor).length!==2 || !source.includes("return show(premium,'premium');")) throw Error("QA gateway drift");
  return source.replace(anchor,`   let result;
   if(mode==='premium' && line===premium){
     try { result=await reader.isolatedStatus(line,premium,mode); } catch { result=null; }
     if(result==null){
       const registry=await reader.isolatedStatus(line,premium,'premium-display');
       if(registry?.payment_enabled===false && registry.state==='active' && registry.tier==='Premium' &&
          /^\\d{4}-\\d{2}-\\d{2}$/.test(registry.expiresAt)){
         result={tier:registry.tier,state:registry.state,expiresAt:registry.expiresAt,care:null,payment_enabled:false};
       }
     }
   }else result=await reader.isolatedStatus(line,premium,mode);`);
}
