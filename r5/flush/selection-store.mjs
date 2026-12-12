// Node-only registry for the local synthetic harness. Each record holds both
// selection and authorization evidence, and is replaced in one transaction.
import {DatabaseSync} from 'node:sqlite';

export function openSelectionStore(path) {
  const db=new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS mock_flush_model (
      scope TEXT PRIMARY KEY,
      version INTEGER NOT NULL CHECK(version > 0),
      state TEXT NOT NULL
    ) STRICT;
  `);
  const select=db.prepare('SELECT version,state FROM mock_flush_model WHERE scope=?');
  const insert=db.prepare('INSERT INTO mock_flush_model(scope,version,state) VALUES(?,?,?)');
  const update=db.prepare('UPDATE mock_flush_model SET version=?,state=? WHERE scope=? AND version=?');
  function read(scope){
    const row=select.get(scope);
    return row?{...JSON.parse(row.state),version:row.version}:{version:0};
  }

  function replace(scope,expected,change){
    db.exec('BEGIN IMMEDIATE');
    try {
      const current=read(scope);
      if(current.version!==expected)return null;
      const next=change(current);
      if(!next)return null;
      const {version:_,...state}=next;
      const serialized=JSON.stringify(state),version=expected+1;
      const result=expected?update.run(version,serialized,scope,expected):insert.run(scope,version,serialized);
      const saved=select.get(scope);
      if(result.changes!==1 || saved?.version!==version || saved.state!==serialized)
        throw Error('mock Flush registry readback failed');
      db.exec('COMMIT');
      return {...state,version};
    }finally{
      if(db.isTransaction)db.exec('ROLLBACK');
    }
  }
  return {read,replace,close:()=>db.close()};
}
