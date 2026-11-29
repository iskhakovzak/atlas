import {z} from 'zod';
import {deleteAccount} from '@/lib/market/account-delete-server';
import {deletionBlockers} from '@/lib/market/account-delete';
import {balanceOf} from '@/lib/market/domain';
import {accessFor, database, failure, HttpError, identity, json, operator, rateLimit, recordAudit, requestJson, sameOrigin, storedAccount} from '@/lib/market/server';

const input=z.object({accountId:z.string().min(1).max(320),revision:z.number().int().nonnegative(),confirm:z.literal(true),acknowledgeBalance:z.boolean()});

export async function POST(request:Request) {
  try {
    sameOrigin(request);
    const staff=await identity();
    const access=await accessFor(staff);
    if(!access.operator||!operator(staff.email))throw new HttpError(403,'err_50');
    await rateLimit(staff.userId+':customer-delete',8,60*60_000);
    const parsed=input.safeParse(await requestJson(request,4096));
    if(!parsed.success)throw new HttpError(400,'err_42');
    const {accountId,revision,acknowledgeBalance}=parsed.data;
    const primary='email:'+staff.email.trim().toLowerCase();
    if(accountId===staff.userId||accountId===primary)throw new HttpError(403,'err_56');
    const attachedOwner=await database().prepare('SELECT 1 FROM market_auth_links WHERE subject=? AND user_id=?').bind(primary,accountId).first();
    if(attachedOwner)throw new HttpError(403,'err_56');
    const current=await storedAccount(accountId);
    if(current.revision!==revision)throw new HttpError(409,'err_4');
    if(deletionBlockers(current.state).length)throw new HttpError(409,'err_41');
    if(balanceOf(current.state)>0&&!acknowledgeBalance)throw new HttpError(400,'err_43');
    const result=await deleteAccount({
      userId:accountId,
      email:accountId.startsWith('email:')?accountId.slice(6):'',
      contact:current.state.launchContact?.phone,
    },current.state);
    await recordAudit(staff,'account.deleted-by-operator','customer',result.pseudonym,{orders:result.summary.orders.total});
    return json({deleted:true});
  } catch(error) {return failure(error,request)}
}
