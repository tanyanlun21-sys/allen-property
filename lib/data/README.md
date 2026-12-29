# Klang Valley rail station index

`klang-valley-rail.json` stores station coordinates and line membership for local property searches. Interchanges can have multiple entries, one per line. It is a station index, not a timetable or a track geometry file.

Sources

- Prasarana and KTMB GTFS static feeds via Malaysia Open Data, licensed CC BY 4.0. [Documentation](https://developer.data.gov.my/realtime-api/gtfs-static), [licence](https://creativecommons.org/licenses/by/4.0/).
- ERL station membership from [KLIA Transit](https://www.kliaekspres.com/products-fares/klia-transit) and [KLIA Ekspres](https://www.kliaekspres.com/about-us). Additional coordinates from [Salak Tinggi](https://en.wikipedia.org/wiki/Salak_Tinggi_ERL_station), [Putrajaya/Cyberjaya](https://en.wikipedia.org/wiki/Putrajaya/Cyberjaya_ERL_station), [KLIA T1](https://en.wikipedia.org/wiki/KLIA_T1_ERL_station), and [KLIA T2](https://zh.wikipedia.org/wiki/吉隆坡国际机场2号航站楼站).
- [Terminal Skypark](https://en.wikipedia.org/wiki/Terminal_Skypark_Komuter_station) is included for map reference. The Skypark service is marked suspended and is excluded from normal nearby searches.

The index includes the Ampang, Sri Petaling, Kelana Jaya, Kajang, Putrajaya, Shah Alam and KL Monorail lines, BRT Sunway, the two KTM commuter corridors, ERL services and the suspended Skypark branch. Feed listings and service status can change. Confirm operating status with the operator before promising a journey.

To rebuild the index, download the two GTFS ZIP files linked in the documentation and run:

```powershell
./scripts/import-rail-stations.ps1 -RapidZip path/to/rapid-rail.zip -KtmbZip path/to/ktmb.zip
```

Review changes to the feed route IDs and the manually maintained ERL and Skypark entries before committing a refreshed index.
