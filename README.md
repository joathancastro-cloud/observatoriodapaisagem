# Observatório da Paisagem

Mapa interativo da região continental de Belém, Pará. O portal reúne métricas da paisagem, temperatura de superfície, indicadores urbanos e dados agregados por setor censitário.

A pasta `dist` contém o site e as camadas preparadas para visualização e consulta. Para abrir a versão local, execute `python -m http.server --directory dist` e acesse `http://localhost:8000`. Os mapas de base e a busca de endereços usam serviços on-line.

O arquivo `vercel.json` configura a publicação estática da pasta `dist`.
