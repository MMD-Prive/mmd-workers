// Isolated QA reader adapter for 1da6ec28. Existing methods still return null when unresolved.
export const installRenewalRead = m=>{
 const key='qa-approved-3513.mjs';
 const src=m[key].replace('premiumSubject,diagnostic=false','premiumSubject').replace('return diagnostic ? reason : member;', 'return member;');
 if(!src.includes("function readQaStatus(env,subject,premiumSubject) {")||!src.includes("    return member;\n  };"))throw Error("Unexpected reader");
 m[key]=src.replace("function readQaStatus(env,subject,premiumSubject) {","function readQaStatus(env,subject,premiumSubject,forRenewal=false) {").replace("    return member;\n  };","    if (forRenewal && reason === 'no_line_match') return {state:'not_linked'};\n    return member;\n  };");
 const base=m['index.mjs'].replace(/  async renewalReadStatus\(subject,premiumSubject\)\{[^}]+\}\n/,'');
 if(!base.includes('  async readMembership(subject,premiumSubject){'))throw Error('Reader entry changed');
 m['index.mjs']=base.replace('  async readMembership(subject,premiumSubject){','  async readRenewalView(subject,premiumSubject){\n    return readQaStatus(this.env,subject,premiumSubject,true);\n  }\n  async readMembership(subject,premiumSubject){');
};
