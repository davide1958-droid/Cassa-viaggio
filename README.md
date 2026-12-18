# Cassa di viaggio

App per gestire la cassa comune di un viaggio di gruppo: spese con foto dello scontrino, cambi valuta, rimborsi a chi non partecipa, resoconto serale e rendiconto per giorno in PDF ed Excel.

Funziona offline e si installa sulla schermata Home di Android (Chrome → menu → "Aggiungi a schermata Home"). I dati restano sul telefono: nessun dato dei viaggi viene salvato in questo repository.

## File per il budget

Dalla scheda Stampa, "Esporta per il budget" crea `CassaViaggio_<nome viaggio>_<AAAA-MM-GG>.csv` secondo la specifica BIL-EXP R0 (14/12/2026): CSV UTF-8, separatore ";", decimali con la virgola, una riga per ogni movimento che riguarda i tuoi soldi. Nome e conti Bunq si impostano in Viaggio › Per il budget. I viaggi possono essere "di gruppo, cassa comune" o "da solo".
