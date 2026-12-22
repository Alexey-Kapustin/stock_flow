alter table stock_balances drop constraint stock_balances_state_check;
alter table stock_balances add constraint stock_balances_state_check check
  (state in ('RECEIVING','QUARANTINE','AVAILABLE','RESERVED','PICKED','PACKED','DISPUTED','IN_TRANSIT'));
