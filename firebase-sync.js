import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, setPersistence, browserLocalPersistence, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBxHobk8ho63t_CcFIfH4nAjpMVzs6YsUg",
  authDomain: "mengnoi-handmade.firebaseapp.com",
  projectId: "mengnoi-handmade",
  storageBucket: "mengnoi-handmade.firebasestorage.app",
  messagingSenderId: "997820522017",
  appId: "1:997820522017:web:189f2548f8c64026d24d60"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let firestore;
try {
  firestore = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (error) {
  console.warn("Firestore persistence setup:", error);
  const { getFirestore } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
  firestore = getFirestore(app);
}

const gate = document.getElementById("cloudGate");
const form = document.getElementById("cloudLoginForm");
const emailInput = document.getElementById("cloudEmail");
const passwordInput = document.getElementById("cloudPassword");
const message = document.getElementById("cloudMessage");
const loginButton = document.getElementById("cloudLoginButton");
let stopSnapshot = null;
let writeQueue = Promise.resolve();
let applyingCloud = false;
let currentUid = null;
const LAST_SYNC_KEY = "mengnoi_cloud_last_synced_v1";

function status(text) {
  const net = document.getElementById("net");
  if (net) net.textContent = text;
  const cloud = document.getElementById("cloudState");
  if (cloud) cloud.textContent = text;
}
function showGate(show) {
  gate.hidden = !show;
  document.querySelector("header").classList.toggle("cloud-locked", show);
  document.querySelector("main.wrap").classList.toggle("cloud-locked", show);
}
function cleanData(value) {
  return {
    buys: Array.isArray(value?.buys) ? value.buys : [],
    ships: Array.isArray(value?.ships) ? value.ships : [],
    customers: Array.isArray(value?.customers) ? value.customers : [],
    materials: Array.isArray(value?.materials) ? value.materials : []
  };
}
function serialize(value) { return JSON.stringify(cleanData(value)); }
function mergeRows(local, remote) {
  const result = [], seen = new Set();
  for (const item of [...(Array.isArray(remote) ? remote : []), ...(Array.isArray(local) ? local : [])]) {
    const key = JSON.stringify(item);
    if (!seen.has(key)) { seen.add(key); result.push(item); }
  }
  return result;
}
function mergeData(local, remote) {
  return {
    buys: mergeRows(local.buys, remote.buys),
    ships: mergeRows(local.ships, remote.ships),
    customers: mergeRows(local.customers, remote.customers),
    materials: mergeRows(local.materials, remote.materials)
  };
}
function cloudDoc(uid) { return doc(firestore, "users", uid, "appData", "main"); }
function rememberSynced(data) {
  try { localStorage.setItem(LAST_SYNC_KEY, serialize(data)); } catch {}
}
async function saveCloud(data, uid = currentUid) {
  if (!uid || uid !== currentUid || applyingCloud) return;
  const safe = cleanData(data);
  writeQueue = writeQueue.then(async () => {
    if (uid !== currentUid) return;
    await setDoc(cloudDoc(uid), { ...safe, updatedAt: serverTimestamp() });
    rememberSynced(safe);
    status(navigator.onLine ? "☁️ ซิงก์แล้ว" : "ออฟไลน์ • รอซิงก์");
  }).catch(error => {
    console.error("Cloud sync failed:", error);
    status(navigator.onLine ? "ซิงก์ไม่สำเร็จ" : "ออฟไลน์ • รอซิงก์");
  });
  return writeQueue;
}
function stopCloudListener() {
  if (stopSnapshot) stopSnapshot();
  stopSnapshot = null;
}
async function connectUser(user) {
  currentUid = user.uid;
  const ref = cloudDoc(user.uid);
  status("กำลังเชื่อมข้อมูล…");
  const local = cleanData(window.MengnoiApp.getData());
  let snap;
  try { snap = await getDoc(ref); }
  catch (error) {
    console.warn("Cloud read unavailable; waiting for Firestore listener:", error);
    status("ออฟไลน์ • ใช้ข้อมูลในเครื่อง");
    snap = null;
  }

  if (snap && !snap.exists()) {
    await saveCloud(local, user.uid);
  } else if (snap && snap.exists()) {
    const remote = cleanData(snap.data());
    let previous = null;
    try { previous = localStorage.getItem(LAST_SYNC_KEY); } catch {}
    const localChanged = previous === null || previous !== serialize(local);
    const chosen = localChanged ? mergeData(local, remote) : remote;
    applyingCloud = true;
    window.MengnoiApp.replaceData(chosen);
    applyingCloud = false;
    if (serialize(chosen) !== serialize(remote)) await saveCloud(chosen, user.uid);
    else rememberSynced(chosen);
  }

  stopCloudListener();
  stopSnapshot = onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
    if (!snapshot.exists()) {
      if (navigator.onLine) saveCloud(window.MengnoiApp.getData(), user.uid);
      return;
    }
    const incoming = cleanData(snapshot.data());
    const current = cleanData(window.MengnoiApp.getData());
    if (serialize(incoming) !== serialize(current)) {
      applyingCloud = true;
      window.MengnoiApp.replaceData(incoming);
      applyingCloud = false;
    }
    rememberSynced(incoming);
    status(snapshot.metadata.fromCache ? "ออฟไลน์ • ข้อมูลที่บันทึกไว้" : "☁️ ซิงก์แล้ว");
  }, error => {
    console.error("Firestore listener:", error);
    status("ซิงก์สะดุด • ข้อมูลในเครื่องยังอยู่");
  });
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  message.textContent = "";
  loginButton.disabled = true;
  loginButton.textContent = "กำลังเข้าสู่ระบบ…";
  try {
    await setPersistence(auth, browserLocalPersistence);
    await signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
  } catch (error) {
    const errors = {
      "auth/invalid-credential": "อีเมลหรือรหัสผ่านไม่ถูกต้องค่ะ",
      "auth/user-not-found": "ไม่พบบัญชีนี้ใน Firebase Authentication",
      "auth/wrong-password": "รหัสผ่านไม่ถูกต้องค่ะ",
      "auth/too-many-requests": "ลองเข้าสู่ระบบใหม่ภายหลังนะคะ"
    };
    message.textContent = errors[error.code] || "เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตและข้อมูลอีกครั้ง";
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "เข้าสู่ระบบ";
  }
});
document.getElementById("cloudReset").addEventListener("click", async () => {
  message.textContent = "";
  const email = emailInput.value.trim();
  if (!email) { message.textContent = "กรอกอีเมลก่อนกดลืมรหัสผ่านค่ะ"; return; }
  try {
    await sendPasswordResetEmail(auth, email);
    message.textContent = "ส่งลิงก์ตั้งรหัสผ่านไปยังอีเมลแล้วค่ะ";
  } catch (error) {
    message.textContent = "ส่งอีเมลไม่สำเร็จ กรุณาตรวจสอบอีเมลและการตั้งค่า Firebase";
  }
});
document.getElementById("cloudLogout").addEventListener("click", async () => {
  if (confirm("ต้องการออกจากระบบใช่ไหมคะ? ข้อมูลที่ซิงก์แล้วจะยังอยู่ในคลาวด์")) await signOut(auth);
});
window.addEventListener("mengnoi:data-change", event => {
  if (currentUid && !applyingCloud) saveCloud(event.detail);
});
window.addEventListener("online", () => {
  if (currentUid) status("ออนไลน์ • กำลังซิงก์");
});
window.addEventListener("offline", () => {
  if (currentUid) status("ออฟไลน์ • บันทึกในเครื่อง");
});
onAuthStateChanged(auth, async user => {
  stopCloudListener();
  currentUid = user?.uid || null;
  if (!user) {
    showGate(true);
    status("กรุณาเข้าสู่ระบบ");
    return;
  }
  showGate(false);
  await connectUser(user);
});
