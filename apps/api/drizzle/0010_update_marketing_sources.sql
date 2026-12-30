ALTER TYPE marketing_source_type
ADD VALUE 'MANUAL';

ALTER TABLE public.source_materials
DROP CONSTRAINT source_materials_url_unique;
