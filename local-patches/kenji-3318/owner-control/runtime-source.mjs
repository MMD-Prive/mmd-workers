// Same Airtable runtime table, scope selector and descending version as
// admin-worker/src/kenji-control-actions.js at 97c9fa89. Server-side only.
// Request two rows to detect an ambiguous highest revision; no display fallback.
export function controlReader({baseId, token, request=fetch}) {
  return async scope => {
    if(scope!=='model_keyword_auto_reply'||!/^app[a-zA-Z0-9]{14}$/.test(baseId)||!token)
      throw Error('control_source_unavailable');
    const u=new URL('https://api.airtable.com/v0/'+baseId+'/tblPRUGp6AxWMM5gQ');
    u.search=new URLSearchParams({maxRecords:'2',pageSize:'2',filterByFormula:'{scope}="model_keyword_auto_reply"',
      'sort[0][field]':'version','sort[0][direction]':'desc'});
    for(const k of ['scope','enabled_state','version']) u.searchParams.append('fields[]',k);
    const r=await request(u,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(5000)});
    if(r.status!==200) throw Error('control_source_unavailable');
    const {records}=await r.json();
    if(!Array.isArray(records)||!records.length||records.length>2) throw Error('control_source_unavailable');
    const rows=records.map(r=>r?.fields);
    if(rows.some(f=>f?.scope!==scope||!Number.isSafeInteger(f.version)||f.version<1||
      !['enabled','disabled'].includes(f.enabled_state))||rows[1]?.version>=rows[0].version)
      throw Error('invalid_control_row');
    const {enabled_state,version}=rows[0];return {scope,enabled_state,version};
  };
}
