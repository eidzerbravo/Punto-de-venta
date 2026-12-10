/* Ajustes para móvil del POS. Se carga después de index.js y no modifica su lógica. */
(function () {
    'use strict';

    // Gráficos: usar la altura del contenedor (.chart-container) en vez de una proporción fija
    if (window.Chart) {
        Chart.defaults.responsive = true;
        Chart.defaults.maintainAspectRatio = false;
    }

    // Al cambiar de sección desde el menú, volver al inicio de la página
    document.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('.navbar-nav .nav-link')) {
            window.scrollTo({ top: 0, behavior: 'auto' });
        }
    });

    document.addEventListener('DOMContentLoaded', function () {
        var modalEl = document.getElementById('mobileCartModal');
        var body = document.getElementById('mobile-cart-body');
        var desktopCart = document.getElementById('desktop-cart');
        if (!modalEl || !body || !desktopCart) return;

        // El carrito móvil es una copia del de escritorio y antes no se actualizaba al
        // cambiar cantidades o quitar productos. Aquí se vuelve a copiar cuando cambia.
        var pending = false;
        function syncMobileCart() {
            if (!modalEl.classList.contains('show')) return;
            body.innerHTML = desktopCart.innerHTML;
        }
        new MutationObserver(function () {
            if (pending) return;
            pending = true;
            requestAnimationFrame(function () { pending = false; syncMobileCart(); });
        }).observe(desktopCart, { childList: true, subtree: true, characterData: true });

        // Las acciones del carrito móvil se reenvían al carrito real
        body.addEventListener('change', function (e) {
            var input = e.target.closest('.cart-quantity-input');
            if (!input) return;
            e.stopPropagation();
            var real = desktopCart.querySelector('.cart-quantity-input[data-id="' + input.dataset.id + '"]');
            if (real) {
                real.value = input.value;
                real.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }, true);

        body.addEventListener('click', function (e) {
            var btn = e.target.closest('button');
            if (!btn) return;
            var real = null;
            if (btn.id === 'finalize-sale-btn') {
                real = desktopCart.querySelector('#finalize-sale-btn');
            } else if (btn.dataset.id) {
                real = desktopCart.querySelector('button[data-id="' + btn.dataset.id + '"]');
            } else {
                return;
            }
            e.stopPropagation();
            if (real) real.click();
        }, true);
    });
})();
