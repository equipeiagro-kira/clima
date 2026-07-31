# EXAAGRO — Chuvas de Roraima

Atlas climático interativo do acumulado de precipitação em Roraima entre março e setembro,
de 1996 a 2026. O ano corrente é atualizado até a data real mais recente disponível.

O projeto transforma dados diários de reanálise em um mapa gradual e comparável entre anos.
Cada célula amostral pode ser selecionada para consultar acumulado, média mensal de dias secos,
maior sequência sem chuva e o período em que ela ocorreu.

## Funcionalidades

- mapa oficial de Roraima com limite territorial do IBGE;
- 292 pontos em grade de 0,25°;
- acumulado de chuva entre 1º de março e 30 de setembro;
- seleção de mês e ano, sincronizada com a linha do tempo;
- pintura e indicadores de seca recalculados para o mês escolhido;
- nomes das 15 sedes municipais sobre o mapa;
- classificação anual El Niño, La Niña ou Neutro com base no ONI da NOAA;
- destaque azul, vermelho ou neutro atrás do mapa conforme a fase ENSO;
- escala espacial vermelho → amarelo → verde com modos absoluto e relativo;
- animação anual, avanço/retorno manual e slider;
- busca direta por ano;
- detalhe clicável de cada célula ERA5;
- layout responsivo e acessível;
- cache anual leve para implantação na Vercel;
- marcas oficiais da Excelência Consultoria e da RUBISCK integradas ao layout.

## Fontes e interpretação

| Informação | Fonte | Resolução/critério |
| --- | --- | --- |
| Precipitação | Open-Meteo Historical Weather API / ECMWF ERA5 | 0,25°, reanálise |
| Ano corrente | ERA5 publicado + NOAA GFS via Open-Meteo | série provisória até ontem |
| Limite estadual | API de Malhas do IBGE | qualidade intermediária |
| Sedes municipais | Localidades do Brasil 2022 / IBGE | pontos oficiais SIRGAS 2000 |
| ENSO | NOAA Climate Prediction Center / ONI | média FMA–ASO |

ERA5 é uma **reanálise meteorológica**, formada pela combinação de observações e modelagem.
Não deve ser apresentada como medição direta de pluviômetro. O GFS não foi usado na série
1996–2025 porque seu arquivo operacional na Open-Meteo começa apenas em 2021.

Neste painel:

- dia seco significa precipitação diária inferior a 1 mm;
- a média de dias secos é apresentada por mês, considerando os sete meses;
- a fase anual é `El Niño` quando o ONI médio FMA–ASO é ≥ 0,5 °C, `La Niña` quando é ≤ -0,5 °C
  e `Neutro` nos demais casos;
- no ano em curso, a fase usa somente as estações ONI já publicadas e aparece como provisória;
- `Comparar anos` usa uma escala absoluta fixa construída com P2/P25/P50/P75/P98 de todos os
  pontos-ano ERA5 completos;
- quando um mês é selecionado, `Comparar anos` usa percentis próprios daquele mesmo mês,
  calculados somente com 1996–2025 completos; a escala sazonal nunca é reutilizada no mapa mensal;
- `Contraste do ano` usa os quartis daquele ano para destacar somente seu padrão espacial;
- no recorte mensal, dias secos e maior sequência seca são calculados dentro dos limites do mês,
  sem herdar sequências que atravessem a virada do calendário;
- a pintura interpola o valor pluviométrico por distância antes de aplicar as cores; não há blur
  de RGB nem sobreposição de quadrados dependente da ordem de desenho.

## Tecnologias

- TypeScript
- Next.js / React
- Tailwind CSS
- TanStack React Query
- date-fns
- componentes no padrão shadcn/ui
- Biome

## Executar localmente

Requisitos: Node.js 20 ou superior e pnpm.

```bash
pnpm install
pnpm dev
```

Acesse `http://localhost:3000`.

## Preparar ou atualizar os dados

Os arquivos prontos para o navegador ficam em `public/data/rainfall`.

```bash
pnpm data:grid
pnpm data:enso
pnpm data:rainfall
pnpm data:current
pnpm data:audit
pnpm data:validate
```

Para retomar somente parte da série:

```bash
pnpm data:rainfall -- --start 2015 --end 2025
```

O gerador:

1. usa a malha do IBGE para montar os pontos internos;
2. consulta precipitação diária ERA5 em lotes;
3. calcula os indicadores sazonais e mensais por ponto;
4. grava um JSON pequeno e imutável para cada ano;
5. ignora automaticamente os anos já existentes.

`pnpm data:current` gera o ano em curso de 1º de março até ontem. A rotina usa ERA5 em todas as
datas já publicadas e completa somente a cauda ainda indisponível com NOAA GFS. A origem,
resolução e quantidade de dias de cada segmento ficam gravadas no próprio JSON.

`pnpm data:audit` recalcula estatísticas espaciais, comparabilidade e a escala absoluta em
`public/data/rainfall-audit.json`. Consulte também [a auditoria técnica](docs/auditoria-dados.md).

A API gratuita da Open-Meteo possui limites por hora. Se ocorrer um erro `429`, aguarde a
renovação da cota e execute o mesmo comando; nenhum ano finalizado será repetido.

## Qualidade

```bash
pnpm lint
pnpm build
pnpm data:audit
pnpm data:validate
```

O workflow de GitHub Actions repete lint e build em cada push e pull request.

## Publicar

### 1. GitHub

Crie um repositório vazio e conecte este diretório:

```bash
git init
git add .
git commit -m "feat: atlas historico de chuvas de Roraima"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/exaagro-chuvas-roraima.git
git push -u origin main
```

### 2. Vercel

1. Entre na Vercel e escolha **Add New → Project**.
2. Importe o repositório do GitHub.
3. Mantenha o preset **Next.js** e os comandos padrão.
4. Publique.

Não é necessária variável de ambiente para usar os arquivos já processados. A chave comercial
da Open-Meteo só é necessária se a geração histórica for executada em infraestrutura própria
com o endpoint de cliente.

## Marcas

As marcas fornecidas estão em `public/brand` e são renderizadas com `next/image` pelo componente
`components/brand-marks.tsx`. A marca RUBISCK permanece sobre vidro negro-violeta para preservar
contraste e identidade visual no rodapé claro.

## Direitos

© 2026 RUBISCK. Todos os direitos reservados.

Os dados mantêm as atribuições de suas fontes originais. Consulte as licenças e termos de uso de
Open-Meteo, ECMWF/Copernicus, NOAA e IBGE antes de uso comercial.
