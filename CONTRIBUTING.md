# Como contribuir

O que mais ajuda é avisar quando uma rede muda a regra. Mande o endereço da página oficial.

Se um arquivo foi lido errado, diga de que programa ele saiu e o que você esperava. Não envie fotos de outras pessoas nem arquivos com local ou nome.

Para mexer no código, você precisa do Node.js 22.18 ou mais novo e do pnpm:

```bash
pnpm install
pnpm run check
```

`pnpm run check` confere os tipos, o estilo e os testes. O app de Mac é montado com `apps/mac/build.sh`.

- Uma mudança por vez, com um teste que falha sem ela.
- Toda regra de rede precisa de fonte e data, em `packages/cleanpost/src/rules.ts`.
- Não aceitamos nada que sirva para esconder o uso de IA, como apagar credenciais C2PA ou marcas d'água.
- Código e comentários em inglês simples. Mensagens para quem usa em português simples.
