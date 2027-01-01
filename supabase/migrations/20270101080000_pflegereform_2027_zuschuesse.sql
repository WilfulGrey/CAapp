-- Pflegereform (Pflegeneuordnungsgesetz, BGBl. 2026 I Nr. 438), in Kraft seit 1. Januar 2027.
-- NICHT vor dem 1. Januar 2027 ausführen. Nur Zuschusswerte; Preise (pricing_config) bleiben unberührt.
-- Neue Angebote rechnen damit den richtigen Eigenanteil; schon gespeicherte Angebote ändern sich nicht.
-- Mehrfach ausführbar. Rückweg: betrag 3539, hinweis 'Bis zu 3.539 €/Jahr (seit 1.7.2025)', label 'Entlastungsbudget (3.539 Euro/Jahr ab Pflegegrad 2)'.

-- Entlastungsbudget: Höchstbetrag Verhinderungspflege je Pflegegrad, § 39 Abs. 1 SGB XI
update public.subsidies_config set
  label = 'Entlastungsbudget (je nach Pflegegrad 1.100 bis 3.000 Euro/Jahr)',
  beschreibung = 'Sind pflegende Angehörige verhindert, zum Beispiel im Urlaub, zahlt die Pflegekasse einen Teil der Vertretung zu Hause (Verhinderungspflege). Seit dem 1. Januar 2027 sind das im Jahr bis zu 1.100 Euro bei Pflegegrad 2, 1.650 Euro bei Pflegegrad 3, 2.375 Euro bei Pflegegrad 4 und 3.000 Euro bei Pflegegrad 5.'
where name = 'entlastungsbudget_neu';

update public.subsidies_values v set betrag = w.betrag, hinweis = w.hinweis
from public.subsidies_config c,
  (values ('2', 1100, 'Bis zu 1.100 €/Jahr (seit 1.1.2027)'),
          ('3', 1650, 'Bis zu 1.650 €/Jahr (seit 1.1.2027)'),
          ('4', 2375, 'Bis zu 2.375 €/Jahr (seit 1.1.2027)'),
          ('5', 3000, 'Bis zu 3.000 €/Jahr (seit 1.1.2027)')) as w(pg, betrag, hinweis)
where v.subsidy_id = c.id and c.name = 'entlastungsbudget_neu'
  and v.bedingung_key = 'pflegegrad' and v.bedingung_value = w.pg;
