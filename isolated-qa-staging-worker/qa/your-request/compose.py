"""Produce only the three reviewed deltas; does not deploy or change bindings."""
from pathlib import Path
from hashlib import sha256
import sys
source,target=map(Path,sys.argv[1:])
pins={
 'entry3250.mjs':'b79a935b881cfb97dd7cdccf5c972ebefa3f3b8f0fbf7b2583e156055ab258eb',
 'payment-evidence-reader.mjs':'954ccd66ea8596ae5c11500ac60ca1e22ddb3f227d6cf8f1e67c49795e9778fa',
 'private-handoff/customer-identity.mjs':'bf450d5bf67855813ad1d44fd589d148a0782edb88df2ab93332b6dcd11e1365'
}
for name,digest in pins.items():
 if sha256((source/name).read_bytes()).hexdigest()!=digest: raise ValueError('Source changed: '+name)
target.mkdir(parents=True,exist_ok=False)
def patch(name,anchor,replacement):
 s=(source/name).read_text()
 if s.count(anchor)!=1: raise ValueError('Missing unique anchor: '+name)
 (target/name).write_text(s.replace(anchor,replacement))
patch('entry3250.mjs',"import {withPaymentEvidence} from './payment-evidence.mjs';","import {withPaymentEvidence} from './payment-evidence.mjs';\nimport {handleYourRequestQa} from './your-request-qa.mjs';")
p=target/'entry3250.mjs'
s=p.read_text()
anchor="async fetch(r,e,c){const uRecent=new URL(r.url);"
if s.count(anchor)!=1: raise ValueError('entry route anchor')
p.write_text(s.replace(anchor,anchor+"\nconst requestQa=await handleYourRequestQa(r,e,verifiedHomeAccount);if(requestQa)return requestQa;"))
patch('payment-evidence-reader.mjs','  read(){return readPaymentEvidence(this.env);}',"""  read(){return readPaymentEvidence(this.env);}
  async readYourRequests(){const {readYourRequests}=await import('./your-request-qa.mjs');return readYourRequests(this.env);}
  async readYourRequestPhoto(slot){const {readYourRequestPhoto}=await import('./your-request-qa.mjs');return readYourRequestPhoto(this.env,slot);}""")
(target/'your-request-qa.mjs').write_bytes(Path(__file__).with_name('your-request-qa.mjs').read_bytes())
