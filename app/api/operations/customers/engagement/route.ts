import {crmCatalogItemUrl,crmCatalogProductLookup,crmEngagementProducts,storefrontCommerce} from '@/lib/market/customer-crm-server';
import {storefrontEngagement} from '@/lib/market/customer-engagement-server';
import {accessFor,failure,HttpError,identity,json,operator} from '@/lib/market/server';

export async function GET(request:Request) {
  try {
    const user=await identity();
    const access=await accessFor(user);
    if(!access.operator||!operator(user.email))throw new HttpError(403,'err_50');
    const [engagement,commerce]=await Promise.all([storefrontEngagement(),storefrontCommerce()]);
    const lookup=engagement.products.length||commerce.products.some(item=>!item.url)
      ? await crmCatalogProductLookup() : ()=>undefined;
    return json({
      engagement:{...engagement,products:crmEngagementProducts(engagement.products,lookup)},
      commerce:{...commerce,products:commerce.products.map(item=>({...item,url:item.url??crmCatalogItemUrl(item.id,lookup)}))},
    });
  } catch(error) {return failure(error,request)}
}
