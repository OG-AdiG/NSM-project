/** Uruchamiany przed hydracją — bez mignięcia jasnego motywu. */
export const themeBootScript = `(function(){try{var k='nsm-theme';var s=localStorage.getItem(k);var d=s==='dark'||(s!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){}})();`;
