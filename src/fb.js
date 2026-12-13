// Ponte entre o app e o Firebase: expõe window.FB com login e um banco
// com a mesma forma que o app já usa (doc/collection, get/set/delete/onSnapshot).
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut, updateProfile,
  EmailAuthProvider, reauthenticateWithCredential, deleteUser
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, enableNetwork, disableNetwork, doc as fdoc, collection as fcol,
  getDoc, getDocs, setDoc, deleteDoc, onSnapshot, query, where, orderBy as forder, limit as flimit
} from 'firebase/firestore';
import { getAI, getGenerativeModel, GoogleAIBackend } from 'firebase/ai';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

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
      set: (data, o) => (o ? setDoc(r, data, o) : setDoc(r, data)).catch(e => { throw mapErr(e); }),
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
    if (config.appCheckKey) { try { initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(config.appCheckKey), isTokenAutoRefreshEnabled: true }); } catch (e) {} }
    let ai = null;
    const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
    let fs;
    try { fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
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
      rede: on => (on ? enableNetwork(fs) : disableNetwork(fs)).catch(() => {}),
      onUser: cb => onAuthStateChanged(auth, cb),
      entrar: (e, s) => signInWithEmailAndPassword(auth, e, s).catch(x => { throw err(x); }),
      cadastrar: async (e, s, nome) => {
        try { const r = await createUserWithEmailAndPassword(auth, e, s); if (nome) await updateProfile(r.user, { displayName: nome }); return r; }
        catch (x) { throw err(x); }
      },
      recuperar: e => sendPasswordResetEmail(auth, e).catch(x => { throw err(x); }),
      sair: () => signOut(auth),
      // Apagar conta: confirma a senha (o Firebase exige login recente) e apaga o usuário
      confirmaSenha: s => reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, s)).catch(x => { throw err(x); }),
      apagarConta: () => deleteUser(auth.currentUser).catch(x => { throw err(x); }),
      // Grimório Agent: conversa com o Gemini pelo Firebase AI Logic (sem chave no app)
      ia: (systemInstruction, model) => {
        if (!ai) ai = getAI(app, { backend: new GoogleAIBackend() });
        const m = getGenerativeModel(ai, { model: model || 'gemini-3.5-flash-lite', systemInstruction, generationConfig: { maxOutputTokens: 1024, temperature: 0.4 } });
        return {
          conversa: (history) => {
            const c = m.startChat({ history: history || [] });
            return {
              enviar: async (texto, onParte) => {
                try {
                  const r = await c.sendMessageStream(texto);
                  let tudo = '';
                  for await (const ch of r.stream) { const t = ch.text(); if (t) { tudo += t; onParte && onParte(tudo); } }
                  return tudo;
                } catch (e) { const x = new Error((e && e.message) || 'IA indisponível'); x.code = (e && e.code) || ''; throw x; }
              }
            };
          }
        };
      }
    };
  }
};
