# Auditoria dos dados e da pintura

Auditoria executada em 30 de julho de 2026 sobre os arquivos agregados e em novas consultas às
APIs oficiais.

## Inconsistências encontradas

1. A série não era GFS desde 1996. Os anos 1996–2018 e 2025 eram ERA5, 2022 era NASA POWER e
   2026 era quase todo NASA POWER com somente dois dias GFS.
2. O GFS histórico disponibilizado pela Open-Meteo começa em 23/03/2021 e não forma uma série
   homogênea para 1996–2026. Para comparação multidecadal, a própria documentação recomenda
   ERA5.
3. O arquivo de 2022 desenhava 292 pontos, mas continha somente 73 células-fonte NASA. A grade
   nativa de 0,5° × 0,625° havia sido repetida numa exibição de 0,25°.
4. O coletor convertia `null` da API em `0`. Isso podia criar chuva zero, dia seco e estiagem
   falsos.
5. A escala era recalculada em cada ano. Assim, uma mesma cor representava valores em milímetros
   diferentes durante a animação.
6. Retângulos maiores que o passo da grade se sobrepunham, o último desenhado prevalecia nas
   bordas e um blur misturava cores depois da classificação.
7. Durante uma troca de ano, o placeholder do React Query podia manter o mapa anterior sob o
   título do ano novo.

## Prova quantitativa de 2022

Uma nova consulta ERA5 para 292 pontos × 214 dias retornou zero valores nulos.

| Métrica | NASA anterior | ERA5 corrigido |
| --- | ---: | ---: |
| Média estadual | 1.608,5 mm | 1.879,2 mm |
| Mínimo | 1.070,4 mm | 1.272,5 mm |
| Mediana | 1.571,8 mm | 1.872,5 mm |
| Máximo | 2.030,5 mm | 3.446,8 mm |
| Média sul | 1.380,8 mm | 1.931,0 mm |
| Média norte | 1.722,9 mm | 1.816,6 mm |
| Sul menos norte | −342,2 mm | +114,4 mm |

A correlação espacial entre o NASA anterior e o ERA5 consultado foi −0,109; o MAE foi 381,4 mm
e o RMSE, 460,3 mm. A percepção de que o sul estava pintado incorretamente era procedente.

## Refatoração aplicada

- 1996–2025: exclusivamente ECMWF ERA5, grade de 0,25° e período completo de 214 dias.
- 2019–2024: arquivos reconstruídos; não há mais anos pendentes.
- 2026: ERA5 de 01/03 a 24/07 e NOAA GFS de 25/07 a 30/07, com 152/152 dias válidos e marca
  provisória.
- Cobertura atual: 31 anos × 292 pontos.
- Escala absoluta robusta: 900 / 1.440 / 1.740 / 1.960 / 2.380 mm, calculada nos percentis
  P2/P25/P50/P75/P98 de 8.760 pontos-ano ERA5.
- Modo opcional de contraste anual com mínimo/quartis/máximo.
- Sete escalas mensais independentes, calculadas com P2/P25/P50/P75/P98 do mesmo mês nos anos
  ERA5 completos; a escala sazonal não é aplicada aos recortes mensais.
- Dias secos e maior sequência seca reprocessados dentro de cada mês para todos os pontos.
- Superfície gradual por interpolação IDW de quatro vizinhos aplicada aos valores em milímetros
  antes da paleta.
- O ano anterior não permanece mais na tela enquanto o próximo está carregando.
- As 15 sedes municipais usam coordenadas oficiais de Localidades do Brasil 2022/IBGE, não
  centróides dos polígonos.

## Validações automatizadas

`pnpm data:validate` agora confere:

- presença dos 31 arquivos;
- fonte ERA5 única em todo ano fechado;
- datas e quantidade de dias esperadas;
- valores finitos e não negativos;
- IDs, ordem e coordenadas da grade;
- soma mensal contra acumulado;
- soma dos dias secos mensais contra o período;
- cobertura diária, datas e sequência de estiagem dentro de cada mês;
- mínimo, média, máximo e contagem do resumo;
- metadados de cobertura e número de células-fonte.

`pnpm data:audit` gera `public/data/rainfall-audit.json` com estatísticas sul/centro/norte,
comparabilidade, alertas e a escala comum.

## Fontes técnicas

- [Open-Meteo Historical Weather API — ERA5](https://open-meteo.com/en/docs/historical-weather-api)
- [Open-Meteo Historical Forecast API — início do GFS](https://open-meteo.com/en/docs/historical-forecast-api)
- [Open-Meteo GFS API](https://open-meteo.com/en/docs/gfs-api)
- [NOAA/NCEI — Global Forecast System](https://www.ncei.noaa.gov/products/weather-climate-models/global-forecast)
- [Copernicus ERA5 diário](https://cds.climate.copernicus.eu/datasets/derived-era5-single-levels-daily-statistics)
- [IBGE — Localidades do Brasil](https://www.ibge.gov.br/geociencias/organizacao-do-territorio/estrutura-territorial/27385-localidades.html)
