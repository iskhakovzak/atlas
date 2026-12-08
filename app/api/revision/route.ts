import {buildRevision} from '@/lib/build-revision';

// Public build marker: which GitHub main commit production runs (null outside a `git archive` build). The Tashkent
// gateway's auto-update (deploy/upcloud/gateway-autoupdate.mjs) waits for it before it takes the same files.
export function GET(){
  return Response.json({revision:buildRevision},{headers:{'Cache-Control':'no-store'}});
}
