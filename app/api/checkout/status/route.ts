import {readOrderIntake} from '@/lib/market/order-intake';
import {database,failure,json} from '@/lib/market/server';

export async function GET(request:Request){
  try{
    const {paused}=await readOrderIntake(database());
    return json({paused});
  }catch(error){return failure(error,request)}
}
