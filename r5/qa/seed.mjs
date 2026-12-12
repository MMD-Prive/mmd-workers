import {examples} from '../vfinal/examples.mjs';
// Fixture input only. Set the synthetic Drive folder metadata BEFORE mock Owner review.
export function seed(a){
  for(const slot of a.slots.values()){
    const row=a.rows.get('new-model-production/v1/runs/'+slot.run_id+'.json');
    const run=JSON.parse(row.text),keys=Object.keys(run.main_photo_folder_names);
    if(keys.length!==1)throw Error('ambiguous demo folder');
    run.main_photo_folder_names[keys[0]]=examples.get(slot.model_id).folder;
    row.text=JSON.stringify(run);
  }
}
export function deposit(a,booking='demo'){
  const {memberRef}=a.member;
  const clientId='client-'+a.side,verificationRef='mock-receipt-'+booking;
  const session={id:'mock-session-'+booking,fields:{session_id:booking,Client:[clientId],'Canonical Model':[a.id],
    confirmation_status:'confirmed',payment_status:'deposit_paid',model_work_lane:a.side==='public'?'public_model':'private_model'}};
  const payment={id:'mock-payment-'+booking,fields:{Client:[clientId],session_id:booking,payment_stage:'deposit',
    'Payment Status':'paid','Verification Status':'verified',Amount:500,official_verification_ref:verificationRef}};
  a.book.bookings.set(memberRef,{verified:true,memberRef,modelId:a.id,side:a.side,clientId,current:booking,
    sessions:[session],payments:[payment]});
  const b={verified:true,memberRef,model_id:a.id,side:a.side,booking,paymentBooking:booking,status:'deposit_paid',
    verificationRef,sessionRecordId:session.id,paymentRecordId:payment.id};
  a.book.deposits.set(memberRef,b);
  return b;
}
