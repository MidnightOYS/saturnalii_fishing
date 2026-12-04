// Original monoline symbols, kept local so controls do not depend on network fonts.
const paths: Record<string,string> = {
 leaf:'<path d="M5 18C2 10 8 4 20 4c0 12-6 18-13 14"/><path d="M4 21l11-12"/>',
 sliders:'<path d="M4 7h8m4 0h4M4 17h3m4 0h9"/><circle cx="14" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
 select:'<path d="M5 3l14 10-7 1-3 7z"/>',place:'<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="8" opacity=".45"/>',
 brush:'<path d="M10 14l7-10a2 2 0 0 1 3 3l-8 9"/><path d="M11 14c-3-1-5 0-5 3 0 2-1 3-3 3 6 2 12 0 8-6z"/>',
 group:'<path d="M12 3l8 5-8 5-8-5zM4 12l8 5 8-5M4 16l8 5 8-5"/>',eraser:'<path d="M4 13l9-10 8 7-10 11H8zM9 8l8 7M11 21h10"/>',
 undo:'<path d="M9 5L4 10l5 5M5 10h8a6 6 0 0 1 0 12" transform="translate(0 -2)"/>',redo:'<path d="M15 5l5 5-5 5m4-5h-8a6 6 0 0 0 0 12" transform="translate(0 -2)"/>',
 close:'<path d="M6 6l12 12M18 6L6 18"/>', eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>', play:'<path d="M8 4l12 8-12 8z"/>',
 add:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="10" cy="10" r="6"/><path d="M15 15l5 5"/>',
 folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>', layers:'<path d="M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
 check:'<path d="m4 12 5 5L20 6"/>', dot:'<circle cx="12" cy="12" r="3"/>',down:'<path d="m6 9 6 6 6-6"/>',
};
export function studioIcon(name:string){return '<svg class="studio-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+(paths[name]||'')+'</svg>';}
