(() => {
  const configEvent = 'melon-booking-time-config';
  const requestEvent = 'melon-booking-config-request';
  if (window.melonBookingClickScheduleInstalled) return;
  window.melonBookingClickScheduleInstalled = true;

  let clickTimer;
  let libraryTimer;
  let buttonObserver;
  let generation = 0;

  function cancelPendingClick() {
    generation++;
    clearTimeout(clickTimer);
    clearTimeout(libraryTimer);
    buttonObserver?.disconnect();
    buttonObserver = undefined;
    clickTimer = undefined;
    libraryTimer = undefined;
  }

  function validTime(value) {
    if (!value || typeof value !== 'object') return false;
    const {h, m, s, ms} = value;
    return Number.isInteger(h) && h >= 0 && h <= 23 &&
      Number.isInteger(m) && m >= 0 && m <= 59 &&
      Number.isInteger(s) && s >= 0 && s <= 59 &&
      Number.isInteger(ms) && ms >= 0 && ms <= 999;
  }

  function setBookingTime({detail} = {}) {
    cancelPendingClick();
    if (!validTime(detail)) return;

    const {h, m, s, ms} = detail;
    const target = new Date();
    target.setHours(h, m, s, ms);
    const targetTime = target.getTime();
    if (Date.now() >= targetTime) return;
    const currentGeneration = generation;
    const deadline = targetTime + 1000;

    function start() {
      if (currentGeneration !== generation || Date.now() > deadline) return;
      if (typeof require !== 'function' || typeof $ !== 'function' ||
          typeof commonCode !== 'object') {
        const remaining = targetTime - Date.now();
        const delay = remaining > 2000 ? 500 : remaining > 250 ? 100 : 25;
        libraryTimer = setTimeout(start, remaining > 0 ? Math.min(remaining, delay) : delay);
        return;
      }
      libraryTimer = undefined;

      require(['js/app/performance/service/reservationService'], function(reservationService) {
        if (currentGeneration !== generation || Date.now() > deadline) return;

        function attemptClick() {
          if (currentGeneration !== generation) return;
          const now = Date.now();
          if (now < targetTime) {
            // A PC clock adjustment can move us back out of the grace period.
            buttonObserver?.disconnect();
            buttonObserver = undefined;
            clearTimeout(clickTimer);
            clickTimer = setTimeout(attemptClick, targetTime - now);
            return;
          }
          if (now > deadline) return cancelPendingClick();

          const button = document.querySelector('#ticketReservation_Btn');
          if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true') {
            if (!buttonObserver) {
              buttonObserver = new MutationObserver(attemptClick);
              buttonObserver.observe(document, {
                subtree: true, childList: true, attributes: true,
                attributeFilter: ['id', 'disabled', 'aria-disabled']
              });
              clickTimer = setTimeout(cancelPendingClick, deadline - now + 1);
            }
            return;
          }

          cancelPendingClick();
          // Keep Melon's reservationInit path for the click this timer triggers.
          $(document).off('click', '#ticketReservation_Btn')
            .on('click', '#ticketReservation_Btn', function() {
              reservationService.service.reservationInit({
                prodId: this.getAttribute('data-prodid'),
                prodTypeCode: this.getAttribute('data-prodtypecode'),
                pocCode: commonCode.POC_CODE_PC,
                btnType: 'B',
                autheTypeCode: this.getAttribute('data-autheTypeCode') ||
                  $('#tciketProcessBox_preSaleAutheTypeCode').val(),
                authYn: this.getAttribute('data-authyn'),
                processType: commonCode.RESERVATION_CLASS_TYPE_DEFAULT
              });
            });
          button.click();
        }

        attemptClick();
      });
    }

    start();
  }

  window.addEventListener(configEvent, setBookingTime);
  window.dispatchEvent(new CustomEvent(requestEvent));
})();
