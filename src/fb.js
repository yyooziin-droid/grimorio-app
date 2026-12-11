// Ponte entre o app e o Firebase: expõe window.FB com login e um banco
// com a mesma forma que o app já usa (doc/collection, get/set/delete/onSnapshot).
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut, updateProfile
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, doc as fdoc, collection as fcol,
  getDoc, getDocs, setDoc, deleteDoc, onSnapshot, query, where, orderBy as forder, limit as flimit
} from 'firebase/firestore';

const mapErr = e => {
  const c = (e && e.code) || '';
  if (c.includes('permission-denied')) return { code: 'negado', message: e.message };
  if (c.includes('resource-exhausted')) return { code: 'quota_exceeded', message: e.message };
  return { code: 'unavailable', message: (e && e.message) || '' };
};
const wrapDoc = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
const wrapQuery = q => ({ docs: q.docs.map(wrapDoc), size: q.size, empty: q.empty, metadata: q.metadata, docChanges: () => q.docChanges().map(c => ({ type: c.type, doc: wrapDoc(c.doc) })) });

function makeDb(fs) {
  const docRef = path => {
    const r = fdoc(fs, path);
    return {
      id: r.id, path,
      get: () => getDoc(r).then(wrapDoc).catch(e => { throw mapErr(e); }),
      set: data => setDoc(r, data).catch(e => { throw mapErr(e); }),
      delete: () => deleteDoc(r).catch(e => { throw mapErr(e); }),
      onSnapshot: (next, err) => onSnapshot(r, s => next(wrapDoc(s)), e => err && err(mapErr(e))),
      collection: sub => colRef(path + '/' + sub)
    };
  };
  const qRef = (path, cons) => ({
    where: (f, op, v) => qRef(path, [...cons, where(f, op, v)]),
    orderBy: (f, d) => qRef(path, [...cons, forder(f, d || 'asc')]),
    limit: n => qRef(path, [...cons, flimit(n)]),
    get: () => getDocs(query(fcol(fs, path), ...cons)).then(wrapQuery).catch(e => { throw mapErr(e); }),
    onSnapshot: (next, err) => onSnapshot(query(fcol(fs, path), ...cons), q => next(wrapQuery(q)), e => err && err(mapErr(e)))
  });
  const colRef = path => ({ ...qRef(path, []), path, doc: id => docRef(path + '/' + id) });
  return { doc: docRef, collection: colRef };
}

window.FB = {
  init(config) {
    const app = initializeApp(config);
    const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
    let fs;
    try { fs = initializeFirestore(app, { localCache: persistentLocalCache() }); }
    catch { fs = initializeFirestore(app, {}); }
    const db = makeDb(fs);
    const err = e => {
      const c = (e && e.code) || '';
      const M = {
        'auth/invalid-email': 'E-mail inválido.',
        'auth/missing-password': 'Digite a senha.',
        'auth/weak-password': 'A senha precisa de pelo menos 6 caracteres.',
        'auth/email-already-in-use': 'Esse e-mail já tem conta. Use "Entrar".',
        'auth/invalid-credential': 'E-mail ou senha errados.',
        'auth/wrong-password': 'E-mail ou senha errados.',
        'auth/user-not-found': 'Não existe conta com esse e-mail.',
        'auth/too-many-requests': 'Muitas tentativas. Espere um pouco.',
        'auth/network-request-failed': 'Sem internet.'
      };
      return new Error(M[c] || 'Não deu certo. Tente de novo.');
    };
    return {
      db,
      onUser: cb => onAuthStateChanged(auth, cb),
      entrar: (e, s) => signInWithEmailAndPassword(auth, e, s).catch(x => { throw err(x); }),
      cadastrar: async (e, s, nome) => {
        try { const r = await createUserWithEmailAndPassword(auth, e, s); if (nome) await updateProfile(r.user, { displayName: nome }); return r; }
        catch (x) { throw err(x); }
      },
      recuperar: e => sendPasswordResetEmail(auth, e).catch(x => { throw err(x); }),
      sair: () => signOut(auth)
    };
  }
};
