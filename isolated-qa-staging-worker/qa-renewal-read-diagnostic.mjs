// Apply only to isolated QA reader 1da6ec28, in memory. No customer record output.
export const addReadDiagnostic = m=>{
const k='qa-approved-3513.mjs';
const a=m[k],b=m['index.mjs'];
if(!a.includes("function readQaStatus(env,subject,premiumSubject) {")||!a.includes("    return member;\n  };")||!b.includes("  async readMembership(subject,premiumSubject){"))throw Error('different reader');
m[k]=a.replace("function readQaStatus(env,subject,premiumSubject) {","function readQaStatus(env,subject,premiumSubject,diagnostic=false) {").replace("    return member;\n  };","    return diagnostic ? reason : member;\n  };");
m['index.mjs']=b.replace("  async readMembership(subject,premiumSubject){","  async renewalReadStatus(subject,premiumSubject){\n    return readQaStatus(this.env,subject,premiumSubject,true);\n  }\n  async readMembership(subject,premiumSubject){");
};
