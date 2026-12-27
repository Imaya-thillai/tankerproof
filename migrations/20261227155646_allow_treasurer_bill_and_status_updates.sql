-- allow treasurer bill and status updates while keeping guard readings immutable

create or replace function private.check_delivery_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tank t
    where t.id = new.tank_id and t.society_id = new.society_id
  ) then
    raise exception 'tank does not belong to society' using errcode = '23503';
  end if;

  if not exists (
    select 1 from public.vendor v
    where v.id = new.vendor_id and v.society_id = new.society_id
  ) then
    raise exception 'vendor does not belong to society' using errcode = '23503';
  end if;

  if tg_op = 'UPDATE' then
    -- Immutable core identity once created
    if new.society_id <> old.society_id
      or new.tank_id <> old.tank_id
      or new.vendor_id <> old.vendor_id then
      raise exception 'delivery society, tank, and vendor cannot be edited' using errcode = '55000';
    end if;

    -- Before reading is immutable once saved
    if old.before_at is not null then
      if new.before_cm is distinct from old.before_cm
        or new.before_photo is distinct from old.before_photo
        or new.before_at is distinct from old.before_at
        or new.captured_before_at is distinct from old.captured_before_at
        or new.ai_before_cm is distinct from old.ai_before_cm
        or new.pump_off is distinct from old.pump_off then
        raise exception 'before reading cannot be edited once saved' using errcode = '55000';
      end if;
    end if;

    -- After reading and measured received litres are immutable once saved.
    -- Billed litres and derived shortfall/status may be adjusted by a treasurer
    -- only until a vendor reply permanently locks the receipt.
    if old.after_at is not null then
      if new.after_cm is distinct from old.after_cm
        or new.after_photo is distinct from old.after_photo
        or new.after_at is distinct from old.after_at
        or new.captured_after_at is distinct from old.captured_after_at
        or new.ai_after_cm is distinct from old.ai_after_cm
        or new.received_l is distinct from old.received_l then
        raise exception 'after reading cannot be edited once saved' using errcode = '55000';
      end if;
    end if;

    -- Vendor reply permanently locks the receipt (status, reply, and billed totals)
    if old.vendor_reply is not null then
      if new.vendor_reply is distinct from old.vendor_reply
        or new.token_used_at is distinct from old.token_used_at
        or new.status is distinct from old.status
        or new.billed_l is distinct from old.billed_l
        or new.short_l is distinct from old.short_l
        or new.short_pct is distinct from old.short_pct then
        raise exception 'vendor-answered receipt cannot be edited' using errcode = '55000';
      end if;
    end if;
  end if;

  return new;
end;
$$;
