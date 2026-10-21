/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  setupFiles: ['reflect-metadata'],
  clearMocks: true,
  transform: {
    '^.+\\.ts$': 'ts-jest',
    // ccxt depende de librerías criptográficas publicadas solo como ESM: se transpilan a CommonJS para Jest.
    '^.+\\.js$': ['ts-jest', { tsconfig: { allowJs: true }, isolatedModules: true }],
  },
  transformIgnorePatterns: ['/node_modules/(?!(@noble|@scure)/)'],
};
