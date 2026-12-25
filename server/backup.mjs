import {DatabaseSync,backup} from 'node:sqlite'
import {resolve,join} from 'node:path'
import {existsSync} from 'node:fs'
const root=resolve(process.env.DATA_DIR||'data')
const db=new DatabaseSync(join(root,'list.sqlite'),{readOnly:true})
const dest=resolve(process.argv[2]||join(root,'list-'+new Date().toISOString().replaceAll(':','-')+'.sqlite'))
if(existsSync(dest))throw new Error('Файл уже существует. Выберите другое имя.')
try{await backup(db,dest);console.log(dest)}finally{db.close()}
