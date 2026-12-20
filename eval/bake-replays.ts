import {readFileSync,writeFileSync} from 'node:fs';
const samples=JSON.parse(readFileSync('web/samples.json','utf8'));
const out:Record<string,unknown>={};
for(const name of ['field','press','orbit']){
 const record=JSON.parse(readFileSync('out/live-'+name+'/recording.json','utf8'));
 const run=JSON.parse(readFileSync('out/live-'+name+'/run.json','utf8'));
 if(record.origin!=='Nexus'||run.metrics.some((m:{status:string})=>m.status!=='ok'))throw Error(name+' is not a complete Nexus run');
 const compose=run.metrics.find((m:{stage:string})=>m.stage==='compose');
 out[name]={kit:{...samples[name],palette:record.review.palette,voice:record.draft.voice,guidance:record.draft.guidance,verification:record.review.verification},backend:compose.backend,totalMs:compose.totalMs};
}
writeFileSync('web/replays.json',JSON.stringify(out,null,2)+'\n');
