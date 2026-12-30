export const STYLE = `
.bookshelf{--accent:var(--gd-accent,var(--gr-accent-text,#1a9fff));position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;background:#171d25;color:#dcdedf;font:14px "Motiva Sans","Segoe UI",Arial,sans-serif}
.bookshelf *{box-sizing:border-box}
.bookshelf button{font:inherit;line-height:20px;color:#b8bcbf;background:none;border:0;border-radius:3px;padding:6px 11px;margin:0;cursor:pointer}
.bookshelf button:hover{color:#fff;background:#ffffff14}
.bookshelf button[aria-pressed=true]{background:#3d4450;color:#fff}
.bookshelf button:focus-visible,.bookshelf input:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.bookshelf header{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;padding:12px 28px;background:#1d2530;flex:none}
.bookshelf h1{font-size:18px;font-weight:600;margin:0;color:#fff}
.bookshelf .bs-count{margin-right:auto;color:#a3aab1;font-variant-numeric:tabular-nums}
.bookshelf input{font:inherit;color:#fff;background:#0f141a;border:1px solid #3d4450;border-radius:3px;padding:5px 10px;width:170px}
.bookshelf .bs-set{display:flex;align-items:center;gap:2px}.bookshelf .bs-set>span{color:#a3aab1;margin-right:6px}
.bookshelf .bs-scroll{flex:1;min-height:0;overflow:hidden auto;padding:28px}
.bookshelf main{position:relative;max-width:1500px;margin:auto}
.bookshelf .bs-empty{text-align:center;margin:80px 0;color:#a3aab1;font-size:16px}
.bookshelf .bs-row{position:absolute;left:0;right:0;display:flex;align-items:flex-end;height:246px;padding:0 18px;perspective:1300px;background:linear-gradient(#0c1016,#131921);border-radius:3px 3px 0 0}
.bookshelf .bs-row:after{content:"";position:absolute;left:-10px;right:-10px;top:100%;height:16px;background:linear-gradient(#4a3a2c,#2c2119);border-radius:0 0 3px 3px;box-shadow:0 12px 18px #0007}
.bookshelf .bs-box,.bookshelf .bs-box:hover{position:relative;flex:none;height:216px;width:var(--w);margin-right:3px;padding:0;border-radius:0;background:none;transform-style:preserve-3d;transition:transform .28s ease,margin .28s ease}
.bookshelf .bs-spine,.bookshelf .bs-cover{position:absolute;top:0;height:216px;backface-visibility:hidden}
.bookshelf .bs-spine{left:0;width:var(--w);background:linear-gradient(90deg,#0006,#fff2 18%,#fff0 45%,#0005),var(--c);border-radius:2px;color:#fff;overflow:hidden}
.bookshelf .bs-spine b{writing-mode:vertical-rl;font-size:13px;font-weight:600;height:178px;width:100%;margin-top:10px;display:flex;align-items:center;white-space:nowrap;overflow:hidden;text-shadow:0 1px 2px #000a;-webkit-mask:linear-gradient(#000 88%,transparent)}
.bookshelf .bs-spine i{position:absolute;bottom:10px;left:50%;width:7px;height:7px;margin-left:-3.5px;border-radius:50%;background:#59bf40;box-shadow:0 0 0 2px #0005}
.bookshelf .bs-cover{left:100%;width:144px;transform-origin:0 50%;transform:rotateY(90deg);background:var(--c);border-radius:0 2px 2px 0;overflow:hidden;color:#fff;text-align:center}
.bookshelf .bs-cover img{display:block;width:100%;height:100%;object-fit:cover}
.bookshelf .bs-cover b{display:block;padding:24px 10px;font-size:15px;overflow-wrap:anywhere}
.bookshelf .bs-spines .bs-cover{opacity:0;transition:opacity .12s}
.bookshelf .bs-spines .bs-box:is(:hover,:focus-visible,.bs-open) .bs-cover{opacity:1}
.bookshelf .bs-spines .bs-box:is(:hover,:focus-visible,.bs-open){transform:translateZ(46px) rotateY(-58deg);margin:0 100px 0 14px;z-index:5}
.bookshelf .bs-row:has(.bs-box:hover) .bs-open:not(:hover){transform:none;margin:0 3px 0 0}
.bookshelf .bs-row:has(.bs-box:hover) .bs-open:not(:hover) .bs-cover{opacity:0}
.bookshelf .bs-covers .bs-box{width:144px;margin-right:12px}
.bookshelf .bs-covers .bs-cover{left:0;transform:none;border-radius:3px;box-shadow:0 5px 12px #0008}
.bookshelf .bs-covers .bs-box:is(:hover,:focus-visible,.bs-open){transform:translateY(-8px)}
.bookshelf footer{flex:none;display:flex;align-items:center;gap:18px;min-height:96px;padding:12px 28px;background:#1d2530;box-shadow:0 -8px 24px #0006;z-index:6}
.bookshelf footer img{height:72px;width:48px;object-fit:cover;border-radius:2px}
.bookshelf footer h2{margin:0 0 4px;font-size:17px;color:#fff}.bookshelf footer p{margin:0;color:#a3aab1}
.bookshelf .bs-words{min-width:0;margin-right:auto}
.bookshelf .bs-disk{text-align:right;color:#a3aab1;white-space:nowrap}.bookshelf .bs-disk strong{display:block;font-size:20px;font-weight:600;color:#fff}
.bookshelf footer button{white-space:nowrap}
.bookshelf .bs-page{background:#3d4450;color:#fff;padding:11px 16px}.bookshelf .bs-page:hover{background:#4d5666}
.bookshelf .bs-play,.bookshelf .bs-play:hover{padding:11px 34px;font-weight:700;color:#fff;background:#45882a;border-radius:2px}
.bookshelf .bs-get,.bookshelf .bs-get:hover{background:#1a70b4}.bookshelf .bs-play:hover{filter:brightness(1.15)}
@media(prefers-reduced-motion:reduce){.bookshelf .bs-box,.bookshelf .bs-box:hover,.bookshelf .bs-cover{transition:none}}
`;
