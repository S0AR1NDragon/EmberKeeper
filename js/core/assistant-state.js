// Provider configuration is stored without credentials; chat history is private to each campaign.
import { settings } from './db.js';
let sessionKey='';
export function assistantConfig() {
  const raw=settings.get('assistant') || {};
  return {mode:['ollama','external'].includes(raw.mode)?raw.mode:'off',model:typeof raw.model==='string'?raw.model:'',localModel:typeof raw.localModel==='string'?raw.localModel:'',endpoint:typeof raw.endpoint==='string'?raw.endpoint:'https://api.openai.com/v1',sources:Array.isArray(raw.sources)?raw.sources:[],configured:!!raw.configured};
}
export function saveAssistantConfig(patch) {
  const clean=assistantConfig();
  if(typeof patch.endpoint==='string'){try{const u=new URL(patch.endpoint);if(u.username||u.password||u.search||u.hash)delete patch.endpoint;}catch{delete patch.endpoint;}}
  for(const k of ['mode','model','localModel','endpoint','sources','configured']) if(Object.prototype.hasOwnProperty.call(patch,k))clean[k]=patch[k];
  try { settings.set('assistant',clean); } catch {}  // Storage can be unavailable in embedded/test environments.
}
export const assistantEnabled=()=>assistantConfig().mode!=='off';
export function getAssistantKey(){return sessionKey;}
export function setAssistantKey(value){sessionKey=String(value || '');}
const historyKey=id=>'emberkeeper-assistant-chat:'+id;
export function loadAssistantHistory(id) {
  try {const value=JSON.parse(localStorage.getItem(historyKey(id)) || '[]');if(!Array.isArray(value))return [];return value.filter(x=>x && ['user','assistant'].includes(x.role) && typeof x.content==='string').slice(-20).map(x=>({role:x.role,content:x.content.slice(0,20000)}));}catch{return [];}
}
export function saveAssistantHistory(id,history) {
  try {localStorage.setItem(historyKey(id),JSON.stringify(history.slice(-20).map(m=>({role:m.role,content:String(m.content).slice(0,20000)}))));}catch{}
}
export function clearAssistantHistory(id) {try{localStorage.removeItem(historyKey(id));}catch{}}
