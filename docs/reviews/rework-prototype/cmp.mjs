import {DatabaseSync} from "node:sqlite"; import fs from "node:fs"
const files=process.argv.slice(2)
const load=(l)=>{const d=new DatabaseSync(":memory:");for(const f of l)for(const s of fs.readFileSync(f,"utf8").split("--> statement-breakpoint"))d.exec(s);return d}
const shape=(d)=>{const o={};for(const {name} of d.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%'").all()){
 const cols=d.prepare(`pragma table_xinfo(${name})`).all().map(c=>[c.name,c.type.toUpperCase(),c.notnull,String(c.dflt_value).toLowerCase(),c.pk].join("|")).sort()
 const fks=d.prepare(`pragma foreign_key_list(${name})`).all().map(f=>[f.table,f.from,f.to,f.on_delete,f.on_update].join("|")).sort()
 const idx=d.prepare(`pragma index_list(${name})`).all().map(i=>{const x=d.prepare(`pragma index_xinfo('${i.name}')`).all().filter(k=>k.key).map(k=>k.name+(k.desc?" desc":""));const sql=d.prepare("select sql from sqlite_master where name=?").get(i.name)?.sql??"";const w=(/WHERE(.*)$/is.exec(sql)?.[1]??"").replace(/["`]|\w+["`]?\./g,"").trim().toLowerCase();return [i.origin==="pk"?"pk":i.unique?"unique":i.name,x.join(),w].join("|")}).sort()
 o[name]={cols,fks,idx}} return o}
const real=shape(load(fs.readdirSync("migrations").filter(f=>f.endsWith(".sql")).sort().map(f=>"migrations/"+f)));const gen=shape(load(files))
let n=0;for(const t of new Set([...Object.keys(real),...Object.keys(gen)]))for(const k of ["cols","fks","idx"]){const a=real[t]?.[k]??[],b=gen[t]?.[k]??[];const x=a.filter(v=>!b.includes(v)),y=b.filter(v=>!a.includes(v));if(x.length||y.length){n++;console.log(t,k,"live only",x,"schema only",y)}}
console.log(n?"DIFFERENT":"SAME",Object.keys(real).length,"tables")
