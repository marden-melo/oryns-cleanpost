# Oryns CleanPost para o Make

Dois módulos: **Conferir um arquivo** e **Tirar dados privados**. Eles chamam a [API do CleanPost](../../README.md#api), que precisa de um endereço na internet, com HTTPS e chave.

1. Crie um app vazio no Make, em Custom Apps.
2. Abra esta pasta no VS Code com a extensão do Make.
3. Em `makecomapp.json`, troque `baseUrl` e `appId` pelos do seu app. Salve a chave de API do Make em `.secrets/apikey`, que nunca deve ir para o Git.
4. Clique com o botão direito em `makecomapp.json` e escolha **Deploy to Make**.

Depois, ligue **Conferir um arquivo** antes do módulo que publica. Quando `Precisa de revisão` vier verdadeiro, mande o post para uma pessoa olhar.
