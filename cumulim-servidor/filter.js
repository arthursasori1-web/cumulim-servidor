// Filtro de palavrões (português e inglês). O servidor é quem decide: o cliente também filtra, mas nunca confie só nele.
const BAD=['porra','caralho','merda','puta','puto','putaria','foda','fodase','foder','fodido','buceta','boceta','cu','cuzao','viado','arrombado','arrombada','desgraca','desgracado','fdp','pqp','vsf','vtnc','crl','cacete','bosta','corno','piranha','vagabunda','vagabundo','punheta','otario','babaca','imbecil','retardado','retardada','mongol','fuck','fucking','shit','bitch','asshole','dick','pussy','cunt','nigger','nigga','bastard','slut','whore','kct','krl','tnc','vadia','safado','safada','escroto','cretino'];
const redu=w=>w.replace(/(.)\1+/g,'$1');
const BADSET=new Set(BAD.map(redu));
function hasBad(text){
  const n=String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')
    .replace(/0/g,'o').replace(/1/g,'i').replace(/3/g,'e').replace(/[4@]/g,'a').replace(/[5$]/g,'s').replace(/7/g,'t');
  const toks=n.split(/[^a-z]+/).filter(Boolean),out=[];let run='';
  for(const t of toks){if(t.length===1)run+=t;else{if(run){out.push(run);run='';}out.push(t);}}
  if(run)out.push(run);
  return out.some(t=>BADSET.has(redu(t)));
}
module.exports={hasBad};
