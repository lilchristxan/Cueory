-- Allow ordinary spaces in short analytics labels such as operating-system names (for example, "Mac OS X").
-- Keep control characters, query/fragment delimiters, and oversized values rejected by the table constraint.
alter table crm.traffic_dim_daily
  drop constraint crm_traffic_dim_shape;

alter table crm.traffic_dim_daily
  add constraint crm_traffic_dim_shape
  check (
    (char_length(dim) between 1 and 200 and dim !~ '[\x01-\x1f\x7f?#]')
    or dim = '(other)'
  );
