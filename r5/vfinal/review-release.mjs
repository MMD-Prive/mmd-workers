// Proposed, read-only decoding for a server-owned QA registry. These field names
// are not live. No browser-provided values or model visibility flags are used.
export function releaseFields(fields){
 const by=fields?.customer_review_decided_by,at=fields?.customer_review_decided_at;
 const digest=fields?.customer_review_sha256;
 if(typeof by!=='string'||!by.trim()||typeof at!=='string'||!Number.isFinite(Date.parse(at))||
    typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest))return null;
 return {ownerApproved:fields.customer_review_status==='approved',audience:'customers',digest,
   decidedAt:Date.parse(at)};
}
// Scope first. A revoked or incomplete row still conflicts with an old approval.
// Do not use row order or client-supplied timestamps to choose a winner.
function summaryDecisions(snapshots){
 const summaries=[],ambiguousRevocations=[];
 if(!Array.isArray(snapshots))return summaries;
 for(const row of snapshots){
   const f=row?.fields;
   if(f?.snapshot_scope!=='customer_profile')continue;
   const links=Array.isArray(f.Model)?f.Model:[];
   const models=links.filter(id=>typeof id==='string'&&id.trim());
   const side=f.customer_review_lane==='public_model'?'public':f.customer_review_lane==='private_model'?'sigil':null;
   if(links.length!==1||models.length!==1||!side){
     // Ambiguity can withdraw text, never authorize it. Even a missing select
     // or broken approval metadata must not erase a linked revocation.
     if(f.customer_review_status==='revoked'){
       ambiguousRevocations.push({models,side,digest:f.customer_review_sha256});
     }
     continue;
   }
   const release=releaseFields(f);
   const text=release?.ownerApproved?
     Object.fromEntries(['th','en','zh'].map(lang=>[lang,f['customer_review_summary_'+lang]??''])):{};
   summaries.push({...release,model:models[0],side,text});
 }
 // Check the complete batch before exposing any approval, regardless of order.
 // Without a usable model link only the exact summary digest identifies a target.
 for(const entry of summaries){
   if(!entry.ownerApproved)continue;
   const blocked=ambiguousRevocations.some(r=>
     (!r.side||r.side===entry.side)&&
     (r.models.length?r.models.includes(entry.model):r.digest===entry.digest));
   if(blocked){entry.ownerApproved=false;entry.text={}}
 }
 return summaries;
}
export function readReviewRegistry(sessions,evidence,snapshots){
 const permissions=[];
 for(const row of evidence){
   const release=releaseFields(row?.fields);
   if(release)permissions.push({...release,evidenceId:row.id});
 }
 return {sessions,evidence,permissions,snapshots,summaries:summaryDecisions(snapshots)};
}
export function currentSummary(data,model,side){
 const unique=items=>{
   const hits=items?.filter(g=>g?.model===model&&g.side===side);
   return hits?.length===1&&hits[0].ownerApproved===true&&hits[0].audience==='customers'?hits[0]:null;
 };
 const cached=unique(data.summaries),fresh=unique(summaryDecisions(data.snapshots));
 if(!cached||!fresh||cached.digest!==fresh.digest||cached.decidedAt!==fresh.decidedAt||
    !['th','en','zh'].every(l=>fresh.text[l]===cached.text?.[l]))return null;
 return fresh;
}
