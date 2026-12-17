export default [{
  ignores: ['node_modules/**','coverage/**'],
}, {
  files: ['**/*.js'],
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: Object.fromEntries(['process','console','Buffer','fetch','AbortSignal','Response','URL'].map(name=>[name,'readonly']))
  },
  rules: {'no-undef':'error','no-unused-vars':['error',{argsIgnorePattern:'^_',caughtErrorsIgnorePattern:'^_'}],'no-unreachable':'error','no-constant-binary-expression':'error'}
}];
