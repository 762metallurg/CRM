-- Companies saved before phones were normalised kept them as typed in search_text, so "+380…" did not find
-- "067…". Rebuilds the key the way companySearchText does. Running it again changes nothing.
UPDATE "company" AS c
SET "search_text" = rebuilt.value
FROM (
  SELECT
    "id",
    btrim(regexp_replace(translate(lower(normalize(concat_ws(' ',
      nullif("name", ''),
      nullif("domain", ''),
      CASE
        WHEN regexp_replace("phone", '[^0-9]', '', 'g') = '' THEN NULL
        WHEN btrim("phone", E' \t\r\n') LIKE '+%' THEN '+' || regexp_replace("phone", '[^0-9]', '', 'g')
        WHEN regexp_replace("phone", '[^0-9]', '', 'g') ~ '^0[0-9]{9}$' THEN '+38' || regexp_replace("phone", '[^0-9]', '', 'g')
        WHEN regexp_replace("phone", '[^0-9]', '', 'g') ~ '^380[0-9]{9}$' THEN '+' || regexp_replace("phone", '[^0-9]', '', 'g')
        ELSE regexp_replace("phone", '[^0-9]', '', 'g')
      END
    ), NFC)), '’ʼ‘`´', repeat('''', 5)), '\s+', ' ', 'g')) AS value
  FROM "company"
  WHERE "phone" <> ''
) AS rebuilt
WHERE c."id" = rebuilt."id" AND c."search_text" IS DISTINCT FROM rebuilt.value;
