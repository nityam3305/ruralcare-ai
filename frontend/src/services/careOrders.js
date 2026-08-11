import { apiRequest } from "./apiClient.js";
async function json(response){const data=await response.json();if(!response.ok)throw new Error(data?.error||"Care order request failed.");return data;}
export async function fetchCareOrders({history=false}={}){return (await json(await apiRequest(`/api/care-orders?history=${history}`))).orders||[];}
export async function createCareOrder(order){return (await json(await apiRequest("/api/care-orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(order)}))).order;}
export async function cancelCareOrder(id){return (await json(await apiRequest(`/api/care-orders/${encodeURIComponent(id)}/cancel`,{method:"PATCH"}))).order;}
export async function updateCareTask(id,input){return (await json(await apiRequest(`/api/care-orders/${encodeURIComponent(id)}/status`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input)}))).order;}
export function canCreateOrder(role){return role==="doctor";}
export function canExecuteTask(role){return role==="nurse";}
export function requiresCompletionDoubleCheck(order){return order?.requiresDoubleCheck===true;}
