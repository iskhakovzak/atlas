import Marketplace from '../../marketplace';
import { CheckoutView } from '../../checkout-view';
import type { Metadata } from 'next';
import { pageLocale } from '../../page-locale';
import { privateMetadata } from '../../route-metadata';
import { readOrderIntake } from '@/lib/market/order-intake';
import { database } from '@/lib/market/server';
// Shared route rules (see app/cart/page.tsx), then the checkout's own layer (redesign stage 6).
import '../../styles/link-pages.css';
import '../../styles/member-pages.css';
import '../../cart-select.css';
import '../../checkout.css';
export async function generateMetadata(): Promise<Metadata> { return privateMetadata('checkout', await pageLocale()); }
// One page for guests and customers: sign-in happens inside it (app/checkout-view.tsx).
export default async function Page({searchParams}:{searchParams:Promise<{placed?:string|string[]}>}){
  const {placed}=await searchParams;
  let initiallyPaused=false;
  if(!placed){
    try{initiallyPaused=(await readOrderIntake(database())).paused}
    catch(error){console.error('Order intake status read failed',error)}
  }
  return <Marketplace view="checkout"><CheckoutView initiallyPaused={initiallyPaused}/></Marketplace>;
}
