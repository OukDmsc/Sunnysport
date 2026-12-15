import {
  state, api, h, frag, money, statusBadge, pageHeader, emptyState, signInPrompt,
  toast, formModal, confirmDialog, navigate, hourLabel, isoDate, fmtDate, loadingBlock
} from './core.js';
import { t } from './i18n.js';

export async function stadiumView() {
  const { pitches } = await api('/api/pitches');
  if (!pitches.length) {
    return frag(pageHeader('Stadium', 'Book a pitch by the hour.'),
      h('div', { class: 'card' }, emptyState('🏟️', 'No pitches available', 'The club is preparing the fields. Please check back soon.')));
  }

  let selected = pitches[0];
  const today = isoDate();
  const maxDate = isoDate(new Date(Date.now() + 60 * 86_400_000));

  const pitchChips = h('div', { class: 'chips' });
  const dateInput = h('input', {
    type: 'date', value: today, min: today, max: maxDate, 'aria-label': 'Booking date',
    onchange: () => loadSlots()
  });
  const slotsBox = h('div', { class: 'slot-area' }, loadingBlock('Loading slots…'));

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
        h('div', { class: 'row wrap' }, h('h2', {}, selected.name), h('span', { class: 'badge' }, selected.kind)),
        h('p', { class: 'muted' }, `${selected.surface} · ${hourLabel(selected.openHour)} - ${hourLabel(selected.closeHour)} · ${t('From {price} / hour', { price: money(selected.fromPriceCents) })}`)
      )
    );
  }

  async function loadSlots() {
    slotsBox.replaceChildren(loadingBlock('Loading slots…'));
    try {
      const data = await api(`/api/pitches/${selected.id}/slots?date=${dateInput.value}`);
      const children = data.slots.map((slot) => h('button', {
        type: 'button',
        class: `slot${slot.available ? '' : ' taken'}`,
        disabled: !slot.available,
        onclick: () => openBooking(selected, dateInput.value, slot)
      },
        h('strong', {}, hourLabel(slot.hour)),
        h('small', {}, slot.available ? money(slot.priceCents) : 'Booked')
      ));
      if (data.slots.every((s) => !s.available)) {
        children.push(h('p', { class: 'muted slot-note' }, 'Every hour is booked on this date. Try another day.'));
      }
      slotsBox.replaceChildren(...children);
    } catch (err) {
      slotsBox.replaceChildren(h('p', { class: 'form-error' }, err.message));
    }
  }

  function openBooking(pitch, date, slot) {
    if (!state.me) { toast(t('Please sign in to book a pitch.'), 'info'); navigate('/login'); return; }
    formModal({
      title: `${pitch.name} · ${fmtDate(`${date}T00:00:00`)} · ${hourLabel(slot.hour)}`,
      submitLabel: 'Request booking',
      note: t('Weekly rates apply: weekdays $10 until 17:00 and $15 after; weekends $15 until 17:00 and $20 after. Staff confirm your booking at the club.'),
      fields: [
        {
          name: 'hours', label: 'How many hours?', type: 'select', value: '1',
          options: Array.from({ length: Math.min(4, pitch.closeHour - slot.hour) }, (_, i) => [String(i + 1), t('{count} hour(s)', { count: i + 1 })])
        },
        { name: 'note', label: 'Note (optional)', placeholder: 'Team name, match or training…' }
      ],
      onSubmit: async (values) => {
        const data = await api('/api/bookings', {
          method: 'POST',
          body: { pitchId: pitch.id, date, startHour: slot.hour, hours: Number(values.hours), note: values.note }
        });
        toast(`Booking #${data.booking.id} requested for ${fmtDate(`${date}T00:00:00`)}.`, 'success');
        await Promise.all([loadSlots(), loadBookings()]);
      }
    });
  }

  const bookingsBox = h('div');
  async function loadBookings() {
    if (!state.me) {
      bookingsBox.replaceChildren(signInPrompt('Sign in to see your bookings.'));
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
                h('p', { class: 'muted small' }, `${hourLabel(b.startHour)} - ${hourLabel(b.startHour + b.hours)} · ${money(b.totalCents)}${b.note ? ` · ${b.note}` : ''}`)
              ),
              h('div', { class: 'row' },
                statusBadge(b.status),
                ['pending', 'confirmed'].includes(b.status)
                  ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => cancelBooking(b) }, 'Cancel')
                  : null
              )
            )
          )))
        : h('div', { class: 'card' }, emptyState('📅', 'No bookings yet', 'Pick a pitch and a free hour above.', h('a', { class: 'btn btn-ghost', href: '#/stadium' }, 'Choose a slot')))
      );
    } catch (err) {
      bookingsBox.replaceChildren(h('p', { class: 'form-error' }, err.message));
    }
  }

  async function cancelBooking(b) {
    const ok = await confirmDialog(`Cancel your booking for ${b.pitchName} on ${fmtDate(`${b.date}T00:00:00`)}?`, {
      title: 'Cancel booking', confirmLabel: 'Cancel booking', danger: true
    });
    if (!ok) return;
    try {
      await api(`/api/bookings/${b.id}`, { method: 'PATCH', body: { status: 'cancelled' } });
      toast('Booking cancelled', 'success');
      await Promise.all([loadBookings(), loadSlots()]);
    } catch (err) { toast(err.message, 'error'); }
  }

  renderPitchChips();
  renderSelected();
  loadSlots();
  loadBookings();

  return frag(
    pageHeader('Stadium', 'Choose a pitch, pick a date and grab your hour.',
      state.me ? h('a', { class: 'btn btn-ghost', href: '#/profile' }, 'My account') : h('a', { class: 'btn btn-primary', href: '#/login' }, 'Sign in to book')),
    h('section', { class: 'card booking-panel' },
      pitchChips,
      selectedBox,
      h('div', { class: 'booking-date' },
        h('label', { class: 'field inline' }, h('span', {}, 'Date'), dateInput)
      ),
      h('div', { class: 'info-card' },
        h('strong', {}, 'Court rates'),
        h('p', { class: 'muted small' }, 'Open 08:00-21:00. Weekdays: $10 until 17:00, $15 after. Weekends: $15 until 17:00, $20 after.')
      ),
      h('div', { class: 'slot-legend' },
        h('span', {}, h('i', { class: 'dot free' }), 'Available'),
        h('span', {}, h('i', { class: 'dot taken' }), 'Booked')
      ),
      slotsBox
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, 'My bookings'), h('p', { class: 'muted' }, 'Your upcoming and past pitch bookings.'))),
      bookingsBox
    )
  );
}
