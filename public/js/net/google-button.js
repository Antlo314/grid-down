// Google's own "Continue with Google" button (Google Identity Services). It's only loaded
// when someone opens the profile screens and the game server has a Google client ID.
// The button hands back an ID token (credential); account.js sends it to the server, which checks it.

let loading = null;
let ready = null;        // client ID the library was set up with
let onCredential = null; // the latest screen's handler

function loadLibrary() {
  if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
  return (loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("Couldn't load Google sign-in")); };
    document.head.appendChild(s);
  }));
}

// Draws the button into el. Returns false if Google's script can't load (blockers, offline).
export async function mountGoogleButton(el, clientId, handler, { text = 'continue_with' } = {}) {
  onCredential = handler;
  try { await loadLibrary(); } catch { return false; }
  const id = window.google.accounts.id;
  if (ready !== clientId) {
    id.initialize({
      client_id: clientId,
      callback: (r) => { if (r && r.credential && onCredential) onCredential(r.credential); },
      auto_select: false,
      cancel_on_tap_outside: true,
      itp_support: true,
    });
    ready = clientId;
  }
  if (!el.isConnected) return true;
  el.innerHTML = '';
  id.renderButton(el, { type: 'standard', theme: 'filled_black', size: 'large', shape: 'pill', text, logo_alignment: 'left', width: Math.max(200, Math.min(380, el.clientWidth || 300)) });
  return true;
}
