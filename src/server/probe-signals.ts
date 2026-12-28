import {z} from 'zod';
import {readFileSync} from 'node:fs';
import {pushLabels} from './push-policy.js';
const categories=z.enum(['notice','assignment','urgent','mention','schedule','reminder']);
export const frameSchema=z.object({time:z.number().int(),signals:z.array(z.object({
  nonce:z.string().uuid(),kind:categories,at:z.number().int(),until:z.number().int()
}).strict()).max(100)}).strict();
export type Signal=z.infer<typeof frameSchema>['signals'][number];
export function readSignals(now:number):Signal[]{
 try{
  const frame=frameSchema.parse(JSON.parse(readFileSync('.local/push/rehearsal-signals.json','utf8')));
  if(frame.time>now+1000||frame.time<now-4000)return [];
  return frame.signals.filter(s=>s.at<=now&&s.at>now-90000&&s.until>now);
 }catch{return []}
}
export function signalLabel(version:string){
 const result=categories.safeParse(version);
 return result.success?pushLabels[result.data]:'';
}
