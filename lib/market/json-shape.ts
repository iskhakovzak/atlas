/** Bounds on the shape of a parsed body, under the byte cap. "[{},{},…]" costs 3 bytes an element, and Zod 3 checks every
 *  element of an array before its .max() and keeps one issue per failure: a 1 MB body of empty objects became millions of
 *  issue objects in memory (GHSA-mrhx-c7xc-m3w5). The largest list any request of Atlas carries is 500 links (catalog
 *  batch), so these limits never touch a real request. */
export const jsonShapeLimits={arrayItems:2_000,nodes:40_000,depth:48} as const;
export function jsonShapeAllowed(value:unknown,limits:{arrayItems:number;nodes:number;depth:number}=jsonShapeLimits):boolean{
 let nodes=0;const stack:Array<[unknown,number]>=[[value,0]];
 while(stack.length){
  const [item,depth]=stack.pop()!;
  if(++nodes>limits.nodes||depth>limits.depth)return false;
  if(Array.isArray(item)){if(item.length>limits.arrayItems)return false;for(const child of item)stack.push([child,depth+1])}
  else if(item&&typeof item==='object')for(const child of Object.values(item))stack.push([child,depth+1]);
 }
 return true;
}
