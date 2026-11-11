module.exports = {
  'apps/api/**/*.{ts,js,mjs}': (filenames) => {
    const files = filenames.map((f) => `"${f}"`).join(' ');
    return [`npx --workspace=api oxlint ${files}`];
  },
  'apps/web/**/*.{ts,tsx,js,jsx,mjs}': (filenames) => {
    const files = filenames.map((f) => `"${f}"`).join(' ');
    return [`npx --workspace=web eslint ${files}`];
  },
};
