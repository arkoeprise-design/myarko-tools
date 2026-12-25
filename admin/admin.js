
import {calculateCommission,payoutStatus} from './commission.mjs';

const $=id=>document.getElementById(id),
project='misho-auto-listing-tool',
key='AIzaSyBgJncEJgmxdsvCy2o-XvI6xoxgyFxqzmU',
root=`projects/${project}/databases/(default)/documents`,
base='https://firestore.googleapis.com/v1/'+root;

let token='',settings=null,refs=[],users=[],ledger=[];

const enc=v=>typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:{stringValue:String(v)};
const fields=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,enc(v)]));
const decode=d=>({id:d.name.split('/').pop(),version:d.updateTime,...Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,v.booleanValue??(v.integerValue!==undefined?Number(v.integerValue):v.stringValue??v.timestampValue)]))});

async function req(url,method='GET',body){
  const r=await fetch(url,{
    method,
    headers:{
      Authorization:'Bearer '+token,
      'Content-Type':'application/json'
    },
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const d=await r.json();
  if(!r.ok)throw Error(d.error?.message||'Request failed');
  return d;
}

async function list(c){
  let a=[],p='';
  do{
    const d=await req(base+'/'+c+'?pageSize=100'+(p?'&pageToken='+encodeURIComponent(p):''));
    a.push(...(d.documents||[]).map(decode));
    p=d.nextPageToken;
  }while(p);
  return a;
}

const write=(path,o,condition)=>({
  update:{name:root+'/'+path,fields:fields(o)},
  ...(condition?{currentDocument:condition}:{})
});

const commit=w=>req(base+':commit','POST',{writes:w});

const patch=(path,o)=>req(
  base+'/'+path+'?'+Object.keys(o).map(k=>'updateMask.fieldPaths='+k).join('&'),
  'PATCH',{fields:fields(o)}
);

function run(fn){
  return async()=>{
    try{
      $('msg').textContent='';
      await fn();
    }catch(e){
      $('msg').textContent=e.message;
    }
  }
}

function button(parent,label,fn){
  const b=document.createElement('button');
  b.textContent=label;
  b.onclick=run(fn);
  parent.append(b);
}

function row(parent,text){
  const a=document.createElement('article');
  a.textContent=text;
  parent.append(a);
  return a;
}

function money(n){
  return '₹'+(n/100).toFixed(2);
}

function amount(s){
  const n=Math.round(Number(s)*100);
  if(!s||!Number.isSafeInteger(n)||n<=0)
    throw Error('Enter a positive amount');
  return n;
}

async function proof(){
  const s=prompt('Enter UTR, or leave blank to attach screenshot');
  if(s===null)throw Error('Cancelled');
  if(s.trim())return {
    utr:s.trim(),
    screenshot:'',
    id:encodeURIComponent(s.trim()).replaceAll('%','_')
  };

  return new Promise((resolve,reject)=>{
    const f=document.createElement('input');
    f.type='file';
    f.accept='image/png,image/jpeg,image/webp';
    f.oncancel=()=>reject(Error('Cancelled'));

    f.onchange=async()=>{
      try{
        const file=f.files[0];
        if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>600000)
          throw Error('Screenshot must be PNG, JPEG or WebP under 600 KB');

        const hash=Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),
          x=>x.toString(16).padStart(2,'0')
        ).join('');

        const r=new FileReader();
        r.onerror=()=>reject(Error('Cannot read screenshot'));
        r.onload=()=>resolve({
          utr:'',
          screenshot:r.result,
          id:'image_'+hash
        });
        r.readAsDataURL(file);
      }catch(e){
        reject(e);
      }
    };
    f.click();
  });
}

async function refresh(){
  try{
    const c=decode(await req(base+'/settings/catalog'));
    for(const k of ['meeshoUrl','meeshoTrial','flipkartUrl','flipkartTrial'])
      $(k).value=c[k]||'';
    $('flipkartActive').checked=c.flipkartActive===true;
  }catch{}

  [refs,users,ledger]=await Promise.all(
    ['referralCodes','users','commissionLedger'].map(list)
  );

  try{
    settings=decode(await req(base+'/settings/commission'));
    $('mode').value=settings.mode;
    $('rate').value=settings.value/100;
  }catch(e){
    settings=null;
  }

  for(const id of ['influencers','customers','balances'])
    $(id).replaceChildren();

  row(
    $('influencers'),
    `Total ${refs.length} | Active ${refs.filter(x=>x.active).length} | Inactive ${refs.filter(x=>!x.active).length}`
  );

  for(const r of refs){
    const customerCount=users.filter(u=>u.referralCode===r.id).length;

    const a=row(
      $('influencers'),
      `${r.name} | ${r.id} | ${r.active?'Active':'Inactive'} | Customers ${customerCount}`
    );

    button(a,'Copy link',async()=>{
      await navigator.clipboard.writeText(
        'https://arkoeprise-design.github.io/myarko-tools/?ref='+r.id
      );
    });

    button(a,r.active?'Deactivate':'Activate',async()=>{
      const active=!r.active;

      await commit([
        write('referralCodes/'+r.id,{
          name:r.name,
          active
        }),
        write('publicReferrals/'+r.id,{
          active
        })
      ]);

      await refresh();
    });

    const earned=ledger
      .filter(x=>x.referralCode===r.id&&x.kind==='earn')
      .reduce((s,x)=>s+x.amount,0);

    const paid=ledger
      .filter(x=>x.referralCode===r.id&&x.kind==='payout')
      .reduce((s,x)=>s+x.amount,0);

    const b=row(
      $('balances'),
      `${r.name} | Earned ${money(earned)} | Paid ${money(paid)} | Due ${money(earned-paid)} | ${paid<=earned?payoutStatus(earned,paid).status:'Review balance'}`
    );

    if(earned>paid)
      button(b,'Record payout',async()=>{
        const n=amount(prompt('Payout amount in INR'));

        if(n>earned-paid)
          throw Error('Exceeds balance');

        const {utr,screenshot,id}=await proof();

        await commit([
          write('commissionLedger/payout_'+id,{
            kind:'payout',
            referralCode:r.id,
            amount:n,
            utr,
            screenshot
          },{exists:false})
        ]);

        await refresh();
      });
  }

  for(const u of users){
    const a=row(
      $('customers'),
      `${u.email||u.id} | ${u.mobile||''} | Referral ${u.referralCode||'Direct'} | ${u.approved?'Approved':'Pending'} | ${u.lifetime?'Lifetime':'Trial'}`
    );

    if(!u.approved)
      button(a,'Approve / start trial',async()=>{
        await req(
          base+'/users/'+u.id+'?updateMask.fieldPaths=approved&updateMask.fieldPaths=trialStartedAt',
          'PATCH',{
            fields:{
              approved:{booleanValue:true},
              trialStartedAt:{timestampValue:new Date().toISOString()}
            }
          }
        );
        await refresh();
      });

    button(a,'Grant lifetime',async()=>{
      await patch('users/'+u.id,{
        approved:true,
        lifetime:true
      });
      await refresh();
    });

    button(a,'Verify payment',async()=>{
      if(!settings)
        throw Error('Set global commission first');

      const n=amount(prompt('Customer payment in INR')),
      {utr,screenshot,id}=await proof();

      const w=[
        write('payments/'+id,{
          uid:u.id,
          amount:n,
          utr,
          screenshot,
          referralCode:u.referralCode||'',
          verified:true
        },{exists:false})
      ];

      if(u.referralCode)
        w.push(
          write('commissionLedger/earn_'+id,{
            kind:'earn',
            referralCode:u.referralCode,
            amount:calculateCommission(n,settings),
            paymentId:id,
            mode:settings.mode,
            rate:settings.value
          },{exists:false})
        );

      await commit(w);
      await refresh();
    });
  }
}

$('sign').onclick=run(async()=>{
  const r=await fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+key,
    {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({
        email:$('email').value,
        password:$('password').value,
        returnSecureToken:true
      })
    }
  );

  const d=await r.json();
  $('password').value='';

  if(!r.ok)
    throw Error(d.error.message);

  token=d.idToken;
  await refresh();

  $('login').hidden=true;
  $('panel').hidden=false;
});

$('logout').onclick=()=>location.reload();

$('refresh').onclick=run(refresh);

$('save').onclick=run(async()=>{
  const mode=$('mode').value,
  value=Math.round(Number($('rate').value)*100);

  calculateCommission(100,{mode,value});

  await commit([
    write('settings/commission',{mode,value})
  ]);

  await refresh();
});

$('add').onclick=run(async()=>{
  const name=$('name').value.trim();

  if(!name)
    throw Error('Enter name');

  const id=crypto.randomUUID()
    .replaceAll('-','')
    .toUpperCase();

  await commit([
    write('referralCodes/'+id,{
      name,
      active:true
    },{exists:false}),

    write('publicReferrals/'+id,{
      active:true
    },{exists:false})
  ]);

  $('name').value='';

  await refresh();

  $('msg').textContent='Referral link created successfully.';
});

$('saveCatalog').onclick=run(async()=>{
  const o={};

  for(const k of ['meeshoUrl','meeshoTrial','flipkartUrl','flipkartTrial'])
    o[k]=$(k).value.trim();

  o.meeshoUrl=o.meeshoUrl||'downloads/Meesho-Auto-Listing.zip';
  o.flipkartActive=$('flipkartActive').checked;

  for(const k of ['meeshoUrl','flipkartUrl'])
    if(o[k]&&o[k]!=='downloads/Meesho-Auto-Listing.zip'&&!/^https:\/\//i.test(o[k]))
      throw Error('Use a direct HTTPS download URL');

  if(o.flipkartActive&&!o.flipkartUrl)
    throw Error('Add Flipkart download URL first');

  await commit([
    write('settings/catalog',o)
  ]);

  $('msg').textContent='Website settings saved.';
});
