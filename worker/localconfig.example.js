// Copie para app/localconfig.js (esse arquivo e ignorado pelo git) e preencha com os dados do seu Worker.
// So a sua versao do app deve ter isso: quem recebe o app sem esse arquivo nao consegue atualizar o catalogo.
window.LOCAL_CONFIG = {
  updateUrl: "https://SEU-WORKER.SEU-USUARIO.workers.dev/",
  updateKey: "A MESMA CHAVE GRAVADA NA VARIAVEL UPDATE_KEY DO WORKER"
};
