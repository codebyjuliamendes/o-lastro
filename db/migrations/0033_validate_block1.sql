-- 0033_validate_block1.sql: VALIDATE das constraints NOT VALID da 0031 (arquivo separado). Refs: PEND-V-74 item 17, PEND-V-75 S5.
set lock_timeout = '3s';
set statement_timeout = '60s';
alter table app.case_parties validate constraint case_parties_removed_by_fkey;
alter table app.clients validate constraint clients_last4_kind_check;
alter table app.parties validate constraint parties_last4_kind_check;
