import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDcbsWzILUzMtUf54nESE-pKNkJS4QAu8s",
  authDomain: "clean-living-c3d7b.firebaseapp.com",
  projectId: "clean-living-c3d7b",
  storageBucket: "clean-living-c3d7b.firebasestorage.app",
  messagingSenderId: "815815702864",
  appId: "1:815815702864:web:ee3002147767d0a1371455"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
