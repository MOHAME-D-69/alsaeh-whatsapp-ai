const fs = require('fs');
const { minify } = require('terser');
const dir = 'C:/Users/Core zone/.gemini/antigravity/brain/c2373e93-584b-4f69-a840-7bcfc320880d/scratch/';
(async () => {
  const wf = JSON.parse(fs.readFileSync(dir + 'updated_workflow_8xfrZVysY5gktrT9.json', 'utf8'));
  const names = ['Format Chat History', 'Build Context', 'Resolve Approved Booking', 'Prepare Customer Reply + Service Summary'];
  const out = {};
  for (const name of names) {
    const node = wf.nodes.find(n => n.name === name);
    const src = node.parameters.jsCode;
    const r = await minify(src, {
      parse: { bare_returns: true },
      compress: { passes: 2, toplevel: false, keep_fargs: true },
      mangle: { toplevel: false },
      format: { ascii_only: false, comments: false }
    });
    const code = '// Minified deploy build ' + new Date().toISOString().slice(0, 10) + ' (source: scratch/build_workflow_update.js)\n' + r.code;
    new Function('$json', '$input', '$', '$execution', code);
    node.parameters.jsCode = code;
    out[name] = code;
    console.log(name, src.length, '->', code.length);
  }
  fs.writeFileSync(dir + 'updated_workflow_min.json', JSON.stringify(wf, null, 2));
  for (const [k, v] of Object.entries(out)) fs.writeFileSync(dir + 'min_' + k.replace(/[^A-Za-z]+/g, '_') + '.js', v);
})();
