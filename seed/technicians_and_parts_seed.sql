-- ============================================================
-- ServiceFlow: Seed data for technicians + parts
-- Run AFTER technicians_and_parts_schema.sql.
-- Safe to re-run: uses INSERT ... ON CONFLICT DO NOTHING.
-- ============================================================


-- ── Technicians ──────────────────────────────────────────────

insert into public.technicians
  (id, name, status, next_available_minutes, certifications, experience_tags,
   cases_resolved_by_family, workload_score)
values
  (
    'tech-001', 'Marcus Johnson', 'Busy', 120,
    array['ISX15 Specialist', 'Advanced Diagnostics', 'Aftertreatment Systems'],
    array['derate', 'aftertreatment', 'isx15'],
    '{"noStart":12,"derate":31,"aftertreatment":24}',
    72
  ),
  (
    'tech-002', 'Sarah Chen', 'Busy', 180,
    array['ISB6.7 Specialist', 'Fuel Systems', 'Electrical Diagnostics'],
    array['fuel-system', 'no-start', 'electrical'],
    '{"noStart":18,"derate":14,"aftertreatment":6}',
    85
  ),
  (
    'tech-003', 'David Martinez', 'Available', 10,
    array['ISX15 Specialist', 'ISB6.7 Specialist', 'Aftertreatment Systems'],
    array['derate', 'aftertreatment', 'roadside'],
    '{"noStart":9,"derate":22,"aftertreatment":19}',
    35
  ),
  (
    'tech-004', 'Emily Rodriguez', 'Available', 5,
    array['ISL9 Specialist', 'Cooling Systems', 'Preventive Maintenance'],
    array['cooling', 'inspection', 'preventive'],
    '{"noStart":4,"derate":8,"aftertreatment":3}',
    20
  ),
  (
    'tech-005', 'James Wilson', 'OffShift', 480,
    array['ISX15 Specialist', 'Field Service'],
    array['roadside', 'no-start'],
    '{"noStart":15,"derate":6,"aftertreatment":2}',
    0
  )
on conflict (id) do nothing;


-- ── Parts Catalog ─────────────────────────────────────────────

insert into public.parts
  (id, name, related_fault_family, availability, eta_days, alternatives)
values
  -- Aftertreatment
  ('part-dpf-core',   'DPF Core Assembly',           'Aftertreatment', 'Backorder',  10, array['part-dpf-clean', 'part-dpf-used']),
  ('part-dpf-clean',  'DPF Clean & Reuse Kit',        'Aftertreatment', 'Limited',    2,  array[]::text[]),
  ('part-dpf-used',   'Reman DPF Assembly',           'Aftertreatment', 'In Stock',   1,  array[]::text[]),
  ('part-nox-sensor', 'NOx Sensor',                   'Aftertreatment', 'In Stock',   1,  array[]::text[]),
  ('part-regen-kit',  'Forced Regen Service Kit',     'Aftertreatment', 'In Stock',   0,  array[]::text[]),
  ('part-doc-assy',   'DOC Assembly',                 'Exhaust Aftertreatment', 'Limited', 3, array[]::text[]),
  ('part-scr-catalyst','SCR Catalyst',                'Exhaust Aftertreatment', 'Backorder', 7, array[]::text[]),
  ('part-def-pump',   'DEF Pump Module',              'Exhaust Aftertreatment', 'In Stock', 1, array[]::text[]),

  -- Fuel System
  ('part-fuel-pump',  'Fuel Pump Assembly',           'Fuel System',  'Limited',    3,  array[]::text[]),
  ('part-fuel-rail',  'Fuel Rail Assembly',           'Fuel System',  'In Stock',   1,  array[]::text[]),
  ('part-fuel-reg',   'Fuel Pressure Regulator',      'Fuel System',  'In Stock',   1,  array[]::text[]),
  ('part-fuel-filter','Primary Fuel Filter',          'Fuel System',  'In Stock',   0,  array[]::text[]),
  ('part-injector',   'Fuel Injector (single)',       'Fuel System',  'Limited',    4,  array[]::text[]),

  -- Air Intake / Turbo
  ('part-turbo-assy', 'Turbocharger Assembly',        'Air Intake / Turbo', 'Limited', 5, array['part-turbo-vgt']),
  ('part-turbo-vgt',  'VGT Actuator',                 'Air Intake / Turbo', 'In Stock', 2, array[]::text[]),
  ('part-boost-sensor','Boost Pressure Sensor',       'Air Intake / Turbo', 'In Stock', 1, array[]::text[]),
  ('part-air-filter', 'Air Filter Element',           'Air Intake / Turbo', 'In Stock', 0, array[]::text[]),
  ('part-intercooler','Charge Air Cooler',            'Air Intake / Turbo', 'Backorder', 8, array[]::text[]),

  -- No Start / Electrical
  ('part-battery-pack','Battery Pack (Heavy Duty)',   'No Start',     'In Stock',   1,  array[]::text[]),
  ('part-starter',    'Starter Motor',                'No Start',     'In Stock',   1,  array[]::text[]),
  ('part-glow-plugs', 'Glow Plug Set (6x)',           'No Start',     'In Stock',   0,  array[]::text[]),
  ('part-harness-repair','Electrical Harness Repair Kit','Other',     'Backorder',  14, array[]::text[]),
  ('part-ecm',        'Engine Control Module (ECM)',  'Electrical Sensors', 'Limited', 6, array[]::text[]),
  ('part-crankshaft-sensor','Crankshaft Position Sensor','Electrical Sensors','In Stock',1,array[]::text[]),

  -- Derate
  ('part-egr-valve',  'EGR Valve',                   'Derate',       'Backorder',  7,  array['part-egr-cleaning-kit']),
  ('part-egr-cleaning-kit','EGR Cleaning Kit',        'Derate',       'Limited',    2,  array[]::text[]),
  ('part-egr-cooler', 'EGR Cooler',                  'Derate',       'Limited',    4,  array[]::text[]),

  -- Cooling System
  ('part-thermostat', 'Engine Thermostat',            'Cooling System','In Stock',  1,  array[]::text[]),
  ('part-water-pump', 'Water Pump Assembly',          'Cooling System','Limited',   3,  array[]::text[]),
  ('part-coolant-temp-sensor','Coolant Temp Sensor',  'Cooling System','In Stock',  1,  array[]::text[]),
  ('part-radiator',   'Radiator Assembly',            'Cooling System','Backorder', 10, array[]::text[])
on conflict (id) do nothing;
