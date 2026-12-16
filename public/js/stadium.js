import {
  state, api, h, frag, money, statusBadge, pageHeader, emptyState, signInPrompt,
  toast, formModal, confirmDialog, navigate, hourLabel, isoDate, fmtDate, loadingBlock
} from './core.js';
import { t } from './i18n.js';

export async function stadiumView() {
  const { pitches } = await api('/api/pitches');
  if (!pitches.length) {
    return frag(pageHeader(t('Stadium'), t('Book a pitch by the hour.')),
      h('div', { class: 'card' }, emptyState(t('No pitches available'), t('The club is preparing the fields. Please check back soon.'))));
  }

  let selected = pitches[0];
  const today = isoDate();
  const maxDate = isoDate(new Date(Date.now() + 60 * 86_400_000));

  const pitchChips = h('div', { class: 'chips' });
  const dateInput = h('input', {
    type: 'date', value: today, min: today, max: maxDate, 'aria-label': t('Booking date'),
    onchange: () => loadSlots()
  });
  const slotsBox = h('div', { class: 'slot-area' }, loadingBlock(t('Loading slots…')));

  function renderPitchChips() {
    pitchChips.replaceChildren(...pitches.map((p) => h('button', {
      type: 'button',
      class: `chip${p.id === selected.id ? ' active' : ''}`,
      onclick: () => { selected = p; renderPitchChips(); renderSelected(); loadSlots(); }
    }, p.name)));
  }

  const selectedBox = h('div', { class: 'selected-pitch' });
  function renderSelected() {
    selectedBox.replaceChildren(
      h('div', { class: 'selected-media' }, selected.image || '🏟️'),
      h('div', {},
        h('div', { class: 'row wrap' }, h('h2', {}, selected.name), h('span', { class: 'badge' }, t(selected.kind))),
        h('p', { class: 'muted' }, `${t(selected.surface)} · ${hourLabel(selected.openHour)} - ${hourLabel(selected.closeHour)} · ${t('From {price} / hour', { price: money(selected.fromPriceCents) })}`)
      )
    );
  }

  async function loadSlots() {
    slotsBox.replaceChildren(loadingBlock(t('Loading slots…')));
    try {
      const data = await api(`/api/pitches/${selected.id}/slots?date=${dateInput.value}`);
      const children = data.slots.map((slot) => h('button', {
        type: 'button',
        class: `slot${slot.available ? '' : ' taken'}`,
        disabled: !slot.available,
        onclick: () => openBooking(selected, dateInput.value, slot)
      },
        h('strong', {}, hourLabel(slot.hour)),
        h('small', {}, slot.available
          ? `${money(slot.priceCents)}${slot.discountPercent ? ` · ${slot.discountPercent}% off` : ''}`
          : t('Booked'))
      ));
      if (data.slots.every((s) => !s.available)) {
        children.push(h('p', { class: 'muted slot-note' }, t('Every hour is booked on this date. Try another day.')));
      }
      slotsBox.replaceChildren(...children);
    } catch (err) {
      slotsBox.replaceChildren(h('p', { class: 'form-error' }, err.message));
    }
  }

  function openBooking(pitch, date, slot) {
    if (!state.me) { toast(t('Please sign in to book a pitch.'), 'info'); navigate('/login'); return; }
    formModal({
      title: t('{name} · {date} · {time}', { name: pitch.name, date: fmtDate(`${date}T00:00:00`), time: hourLabel(slot.hour) }),
      submitLabel: t('Request booking'),
      note: `${t('Weekly rates apply: weekdays $10 until 5:00 PM and $15 after; weekends $15 until 5:00 PM and $20 after. Staff confirm your booking at the club.')}${state.me.membership ? ` ${t('{name} members save {percent}% on this booking.', { name: t(state.me.membership.name), percent: state.me.membership.discountPercent })}` : ` ${t('Standard accounts receive no member discount.')}`}`,
      fields: [
        {
          name: 'hours', label: t('How many hours?'), type: 'select', value: '1',
          options: Array.from({ length: Math.min(4, pitch.closeHour - slot.hour) }, (_, i) => [String(i + 1), t('{count} hour(s)', { count: i + 1 })])
        },
        { name: 'note', label: t('Note (optional)'), placeholder: t('Team name, match or training…') }
      ],
      onSubmit: async (values) => {
        const data = await api('/api/bookings', {
          method: 'POST',
          body: { pitchId: pitch.id, date, startHour: slot.hour, hours: Number(values.hours), note: values.note }
        });
        toast(t('Booking #{id} requested for {date}.', { id: data.booking.id, date: fmtDate(`${date}T00:00:00`) }), 'success');
        await Promise.all([loadSlots(), loadBookings()]);
      }
    });
  }

  const bookingsBox = h('div');
  async function loadBookings() {
    if (!state.me) {
      bookingsBox.replaceChildren(signInPrompt(t('Sign in to see your bookings.')));
      return;
    }
    bookingsBox.replaceChildren(loadingBlock());
    try {
      const { bookings } = await api('/api/bookings');
      bookingsBox.replaceChildren(bookings.length
        ? h('div', { class: 'stack' }, ...bookings.map((b) => h('article', { class: 'card booking-card' },
            h('div', { class: 'row between wrap' },
              h('div', {},
                h('h3', {}, `${b.pitchName} · ${fmtDate(`${b.date}T00:00:00`)}`),
                h('p', { class: 'muted small' }, `${hourLabel(b.startHour)} - ${hourLabel(b.startHour + b.hours)} · ${money(b.totalCents)}${b.discountCents ? ` · ${t('Saved {amount}', { amount: money(b.discountCents) })}` : ''}${b.note ? ` · ${b.note}` : ''}`)
              ),
              h('div', { class: 'row' },
                statusBadge(b.status),
                ['pending', 'confirmed'].includes(b.status)
                  ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => cancelBooking(b) }, t('Cancel'))
                  : null
              )
            )
          )))
        : h('div', { class: 'card' }, emptyState('📅', t('No bookings yet'), t('Pick a pitch and a free hour above.'), h('a', { class: 'btn btn-ghost', href: '#/stadium' }, t('Choose a slot'))))
      );
    } catch (err) {
      bookingsBox.replaceChildren(h('p', { class: 'form-error' }, err.message));
    }
  }

  async function cancelBooking(b) {
    const ok = await confirmDialog(t('Cancel your booking for {pitch} on {date}?', {
      pitch: b.pitchName, date: fmtDate(`${b.date}T00:00:00`)
    }), {
      title: t('Cancel booking'), confirmLabel: t('Cancel booking'), danger: true
    });
    if (!ok) return;
    try {
      await api(`/api/bookings/${b.id}`, { method: 'PATCH', body: { status: 'cancelled' } });
      toast(t('Booking cancelled'), 'success');
      await Promise.all([loadBookings(), loadSlots()]);
    } catch (err) { toast(err.message, 'error'); }
  }

  renderPitchChips();
  renderSelected();
  loadSlots();
  loadBookings();

  return frag(
    pageHeader(t('Stadium'), t('Choose a pitch, pick a date and grab your hour.'),
      state.me ? h('a', { class: 'btn btn-ghost', href: '#/profile' }, t('My account')) : h('a', { class: 'btn btn-primary', href: '#/login' }, t('Sign in to book'))),
    h('section', { class: 'card booking-panel' },
      pitchChips,
      selectedBox,
      h('div', { class: 'booking-date' },
        h('label', { class: 'field inline' }, h('span', {}, 'Date'), dateInput)
      ),
      h('div', { class: 'info-card' },
        h('strong', {}, t('Court rates')),
        h('p', { class: 'muted small' }, t('Open 8:00 AM-9:00 PM. Weekdays: $10 until 5:00 PM, $15 after. Weekends: $15 until 5:00 PM, $20 after.'))
      ),
      h('div', { class: 'slot-legend' },
        h('span', {}, h('i', { class: 'dot free' }), t('Available')),
        h('span', {}, h('i', { class: 'dot taken' }), t('Booked'))
      ),
      slotsBox
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, t('My bookings')), h('p', { class: 'muted' }, t('Your upcoming and past pitch bookings.')))),
      bookingsBox
    )
  );
}
