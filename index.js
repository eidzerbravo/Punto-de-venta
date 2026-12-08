document.addEventListener('DOMContentLoaded', () => {
    // --- DATABASE SETUP (DEXIE.JS) ---
    const db = new Dexie('posDatabase');
    db.version(8).stores({
        products: '++id, nombre, categoria, cantidad, precioVenta, precioCompra',
        sales: '++id, fecha, total, gananciaTotal, pagoTrabajador, items, paymentMethod',
        categories: '++id, &nombre',
        cashSessions: '++id, startDate, endDate, startAmount, endAmount, expectedAmount, status', // 'open', 'closed'
        cashMovements: '++id, sessionId, type, amount, description, date', // 'in', 'out'
        settings: '&key', // for storing key-value pairs like admin PIN, worker settings
        stockMovements: '++id, productId, date, type, quantityChange, reason, newStock' // New table for history
    });

    // --- STATE MANAGEMENT ---
    let currentSection = 'dashboard';
    let cart = [];
    let salesChart, categorySalesChart, weeklySalesChart;
    let confirmationModal, productModal, receiptModal, paymentModal, cashModal, mobileCartModal, adminPinModal, stockHistoryModal;
    let currentCashSession = null;
    let currentUserRole = 'worker';
    let adminPin = '1234'; // Default value, will be loaded from DB
    let workerPercentage = 25; // Default 25%
    let workerFixedSalary = 0; // Default 0 (no fixed salary)
    let isProcessingSale = false; // Prevent double clicks

    // --- UI ELEMENT SELECTORS ---
    const sections = document.querySelectorAll('.content-section');
    const navLinks = document.querySelectorAll('.nav-link');
    const floatingCartBtn = document.getElementById('floating-cart-btn');

    // --- INITIALIZATION ---
    async function initializeApp() {
        initModals();
        initTheme();
        await loadAdminPin();
        await loadWorkerSettings();
        currentUserRole = sessionStorage.getItem('userRole') || 'worker';
        setupEventListeners();
        updateUIAccess(); // Initial UI setup based on role
        await seedInitialData();
        
        // Load initial data for all background sections to ensure consistency
        await refreshGlobalData();
        
        navigateTo(currentSection);
    }
    
    // Helper function to ensure consistent "Day" definition across Dashboard and Reports
    // This fixes the bug where Reports and Dashboard showed different numbers due to time offsets
    function getDayRange(dateObj) {
        const start = new Date(dateObj);
        start.setHours(0, 0, 0, 0);
        const end = new Date(dateObj);
        end.setHours(23, 59, 59, 999);
        return { start, end };
    }

    // Centralized function to refresh data across the app
    // This prevents the "ghost data" issue where deleting a sale didn't update the dashboard total
    async function refreshGlobalData() {
        await loadCurrentCashSession();
        await loadDashboardData(); // Always recalculate dashboard totals from DB
        await loadCashManagementData(); // Update cashbox calculations
    }
    
    function initModals() {
        confirmationModal = new bootstrap.Modal(document.getElementById('confirmationModal'));
        productModal = new bootstrap.Modal(document.getElementById('productModal'));
        receiptModal = new bootstrap.Modal(document.getElementById('receiptModal'));
        paymentModal = new bootstrap.Modal(document.getElementById('paymentModal'));
        cashModal = new bootstrap.Modal(document.getElementById('cashModal'));
        mobileCartModal = new bootstrap.Modal(document.getElementById('mobileCartModal'));
        adminPinModal = new bootstrap.Modal(document.getElementById('adminPinModal'));
        stockHistoryModal = new bootstrap.Modal(document.getElementById('stockHistoryModal'));
    }

    // --- DARK MODE THEME ---
    function initTheme() {
        const themeToggle = document.getElementById('theme-toggle');
        const navbar = document.querySelector('.navbar');
        const storedTheme = localStorage.getItem('theme') || 'light';
        
        document.body.setAttribute('data-theme', storedTheme);
        themeToggle.innerHTML = storedTheme === 'dark' ? '<i class="bi bi-sun-fill"></i>' : '<i class="bi bi-moon-stars-fill"></i>';
        if (storedTheme === 'dark') {
            navbar.classList.remove('navbar-light');
            navbar.classList.add('navbar-dark');
        } else {
            navbar.classList.remove('navbar-dark');
            navbar.classList.add('navbar-light');
        }


        themeToggle.addEventListener('click', () => {
            let newTheme = document.body.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
            document.body.setAttribute('data-theme', newTheme);
            localStorage.setItem('theme', newTheme);
            themeToggle.innerHTML = newTheme === 'dark' ? '<i class="bi bi-sun-fill"></i>' : '<i class="bi bi-moon-stars-fill"></i>';
            if (newTheme === 'dark') {
                navbar.classList.remove('navbar-light');
                navbar.classList.add('navbar-dark');
            } else {
                navbar.classList.remove('navbar-dark');
                navbar.classList.add('navbar-light');
            }
            updateChartThemes();
        });
    }

    function updateChartThemes() {
        const isDark = document.body.getAttribute('data-theme') === 'dark';
        const textColor = isDark ? 'rgba(255, 255, 255, 0.8)' : 'rgba(0, 0, 0, 0.8)';
        const gridColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)';

        const chartOptions = {
            scales: {
                y: { 
                    beginAtZero: true,
                    ticks: { color: textColor },
                    grid: { color: gridColor }
                },
                x: {
                    ticks: { color: textColor },
                    grid: { color: gridColor }
                }
            },
            plugins: {
                legend: {
                    labels: { color: textColor }
                }
            }
        };
        
        [salesChart, weeklySalesChart].forEach(chart => {
            if (chart) {
                chart.options = {...chart.options, ...chartOptions };
                chart.update();
            }
        });
        if (categorySalesChart) {
            categorySalesChart.options.plugins.legend.labels.color = textColor;
            categorySalesChart.update();
        }
    }


    // --- DATA SEEDING ---
    async function seedInitialData() {
        const productCount = await db.products.count();
        if (productCount === 0) {
            console.log("No products found, seeding initial data...");
            const initialCategories = [
                { nombre: 'Escolar' }, { nombre: 'Oficina' }, { nombre: 'Chucherías' }
            ];
            await db.categories.bulkAdd(initialCategories);
            const initialProducts = [
                { nombre: 'Lápiz', categoria: 'Escolar', cantidad: 100, precioVenta: 15.00, precioCompra: 5.00 },
                { nombre: 'Libreta', categoria: 'Escolar', cantidad: 50, precioVenta: 50.00, precioCompra: 20.00 },
                { nombre: 'Goma de borrar', categoria: 'Escolar', cantidad: 4, precioVenta: 10.00, precioCompra: 3.00 },
                { nombre: 'Bolígrafo Azul', categoria: 'Oficina', cantidad: 120, precioVenta: 25.00, precioCompra: 10.00 },
                { nombre: 'Galletas', categoria: 'Chucherías', cantidad: 3, precioVenta: 40.00, precioCompra: 25.00 },
                { nombre: 'Refresco', categoria: 'Chucherías', cantidad: 24, precioVenta: 60.00, precioCompra: 35.00 },
            ];
            for(const product of initialProducts) {
                const id = await db.products.add(product);
                await logStockMovement(id, 'Ajuste Inicial', product.cantidad, 'Datos de ejemplo', product.cantidad);
            }
        }
    }

    // --- EVENT LISTENERS SETUP ---
    function setupEventListeners() {
        const navbarToggler = document.querySelector('.navbar-toggler');
        const navbarCollapse = document.querySelector('.navbar-collapse');
        const bsCollapse = new bootstrap.Collapse(navbarCollapse, { toggle: false });

        navLinks.forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                navigateTo(e.target.getAttribute('data-section'));
                 if (navbarToggler.offsetParent !== null) { // Check if toggler is visible
                    bsCollapse.hide();
                }
            });
        });

        document.getElementById('add-product-btn').addEventListener('click', openProductModalForCreate);
        document.getElementById('product-form').addEventListener('submit', saveProduct);
        document.getElementById('finalize-sale-btn').addEventListener('click', promptForPaymentMethod);
        document.getElementById('generate-report-btn').addEventListener('click', generateReport);
        document.getElementById('print-receipt-btn').addEventListener('click', printReceipt);
        document.getElementById('add-category-btn').addEventListener('click', addNewCategory);
        document.getElementById('sales-search-input').addEventListener('input', (e) => {
            const activeCategoryEl = document.querySelector('#category-filters-sales .category-filter-btn.active');
            if (activeCategoryEl) {
                const activeCategory = activeCategoryEl.dataset.category;
                renderProductsForSale(activeCategory, e.target.value);
            }
        });
        document.getElementById('inventory-search-input').addEventListener('input', (e) => {
            renderProductsForInventory(e.target.value);
        });
        document.getElementById('pay-cash-btn').addEventListener('click', () => processSale('Efectivo'));
        document.getElementById('pay-transfer-btn').addEventListener('click', () => processSale('Transferencia'));
        document.getElementById('export-sales-btn').addEventListener('click', exportSalesToCSV);
        document.getElementById('import-products-btn').addEventListener('click', () => document.getElementById('import-products-input').click());
        document.getElementById('import-products-input').addEventListener('change', handleProductImport);
        document.getElementById('export-inventory-btn').addEventListener('click', exportInventoryToCSV);
        document.getElementById('backup-btn').addEventListener('click', exportDatabase);
        document.getElementById('restore-btn').addEventListener('click', () => document.getElementById('restore-input').click());
        document.getElementById('restore-input').addEventListener('change', importDatabase);

        floatingCartBtn.addEventListener('click', () => {
             document.getElementById('mobile-cart-body').innerHTML = document.getElementById('desktop-cart').innerHTML;
             mobileCartModal.show();
             // Re-attach event listeners for cloned cart content
            const mobileFinalizeBtn = document.getElementById('mobile-cart-body').querySelector('#finalize-sale-btn');
            if (mobileFinalizeBtn) mobileFinalizeBtn.addEventListener('click', promptForPaymentMethod);
             document.querySelectorAll('#mobile-cart-body .cart-quantity-input').forEach(input => {
                input.addEventListener('change', (e) => updateCartItemQuantity(parseInt(e.target.dataset.id), parseInt(e.target.value)));
             });
             document.querySelectorAll('#mobile-cart-body .btn-danger').forEach(btn => {
                btn.addEventListener('click', (e) => removeCartItem(parseInt(e.currentTarget.dataset.id)));
             });
        });
        
        // Admin Access Listeners
        document.getElementById('admin-access-btn').addEventListener('click', () => {
            if (currentUserRole === 'admin') {
                logoutAdmin();
            } else {
                adminPinModal.show();
            }
        });

        document.getElementById('admin-pin-form').addEventListener('submit', (e) => {
            e.preventDefault();
            const pinInput = document.getElementById('admin-pin-input');
            if (pinInput.value === adminPin) {
                loginAdmin();
            } else {
                showToast('PIN incorrecto', 'error');
                pinInput.value = '';
            }
        });

        document.getElementById('change-pin-form').addEventListener('submit', handleChangePin);
        document.getElementById('worker-pay-config-form').addEventListener('submit', saveWorkerSettings);
    }

    // --- USER ROLES & ACCESS CONTROL ---
    async function loadAdminPin() {
        const pinSetting = await db.settings.get('adminPin');
        if (pinSetting) {
            adminPin = pinSetting.value;
        } else {
            // If no PIN is set, create the default one
            await db.settings.put({ key: 'adminPin', value: '1234' });
            adminPin = '1234';
        }
    }
    
    async function loadWorkerSettings() {
        const percentageSetting = await db.settings.get('workerPercentage');
        if (percentageSetting) {
            workerPercentage = parseFloat(percentageSetting.value);
        } else {
            await db.settings.put({ key: 'workerPercentage', value: 25 });
        }
        
        const salarySetting = await db.settings.get('workerFixedSalary');
        if (salarySetting) {
            workerFixedSalary = parseFloat(salarySetting.value);
        } else {
            await db.settings.put({ key: 'workerFixedSalary', value: 0 });
        }
        
        // Update input fields in config section
        document.getElementById('worker-percentage').value = workerPercentage;
        document.getElementById('worker-fixed-salary').value = workerFixedSalary;
    }
    
    async function saveWorkerSettings(e) {
        e.preventDefault();
        const newPercentage = parseFloat(document.getElementById('worker-percentage').value);
        const newFixedSalary = parseFloat(document.getElementById('worker-fixed-salary').value);
        
        if (isNaN(newPercentage) || newPercentage < 0 || newPercentage > 100) {
            showToast('El porcentaje debe estar entre 0 y 100.', 'error');
            return;
        }
        if (isNaN(newFixedSalary) || newFixedSalary < 0) {
            showToast('El salario fijo no puede ser negativo.', 'error');
            return;
        }
        
        await db.settings.put({ key: 'workerPercentage', value: newPercentage });
        await db.settings.put({ key: 'workerFixedSalary', value: newFixedSalary });
        
        workerPercentage = newPercentage;
        workerFixedSalary = newFixedSalary;
        
        showToast('Configuración de pago actualizada.');
        
        // Refresh dashboard to reflect new calculation rules
        await refreshGlobalData();
    }

    function loginAdmin() {
        currentUserRole = 'admin';
        sessionStorage.setItem('userRole', 'admin');
        updateUIAccess();
        adminPinModal.hide();
        document.getElementById('admin-pin-input').value = '';
        showToast('Modo administrador activado');
    }

    function logoutAdmin() {
        currentUserRole = 'worker';
        sessionStorage.removeItem('userRole');
        updateUIAccess();
        showToast('Modo administrador desactivado');
        navigateTo('dashboard'); // Go to a safe page
    }

    function updateUIAccess() {
        const navInventario = document.getElementById('nav-inventario');
        const navConfiguracion = document.getElementById('nav-configuracion');
        const adminAccessBtn = document.getElementById('admin-access-btn');
        const addProductBtn = document.getElementById('add-product-btn');
        const importProductsBtn = document.getElementById('import-products-btn');
        const exportInventoryBtn = document.getElementById('export-inventory-btn');

        if (currentUserRole === 'admin') {
            navInventario.style.display = 'list-item';
            navConfiguracion.style.display = 'list-item';
            adminAccessBtn.innerHTML = '<i class="bi bi-unlock-fill"></i>';
            adminAccessBtn.title = 'Cerrar sesión de administrador';
            if (addProductBtn) addProductBtn.style.display = 'inline-block';
            if (importProductsBtn) importProductsBtn.style.display = 'inline-block';
            if (exportInventoryBtn) exportInventoryBtn.style.display = 'inline-block';
        } else { // worker
            navInventario.style.display = 'none';
            navConfiguracion.style.display = 'none';
            adminAccessBtn.innerHTML = '<i class="bi bi-lock-fill"></i>';
            adminAccessBtn.title = 'Acceso de administrador';
            if (addProductBtn) addProductBtn.style.display = 'none';
            if (importProductsBtn) importProductsBtn.style.display = 'none';
            if (exportInventoryBtn) exportInventoryBtn.style.display = 'none';

            // If worker is on a restricted page, kick them out
            if (currentSection === 'inventario' || currentSection === 'configuracion') {
                navigateTo('dashboard');
            }
        }
        // Force re-render of current view to show/hide admin buttons on cards
        if (currentSection === 'inventario') renderProductsForInventory();
    }
    
    async function handleChangePin(e) {
        e.preventDefault();
        const currentPin = document.getElementById('current-pin').value;
        const newPin = document.getElementById('new-pin').value;
        const confirmNewPin = document.getElementById('confirm-new-pin').value;

        if (currentPin !== adminPin) {
            showToast('El PIN actual es incorrecto.', 'error');
            return;
        }
        if (newPin.length !== 4 || !/^\d{4}$/.test(newPin)) {
            showToast('El nuevo PIN debe ser de 4 dígitos numéricos.', 'error');
            return;
        }
        if (newPin !== confirmNewPin) {
            showToast('Los nuevos PINs no coinciden.', 'error');
            return;
        }
        if (newPin === adminPin) {
            showToast('El nuevo PIN no puede ser igual al actual.', 'error');
            return;
        }

        try {
            await db.settings.put({ key: 'adminPin', value: newPin });
            adminPin = newPin;
            showToast('PIN actualizado correctamente.');
            e.target.reset(); // Clear the form
        } catch (error) {
            console.error('Error updating PIN:', error);
            showToast('Hubo un error al actualizar el PIN.', 'error');
        }
    }

    // --- NAVIGATION ---
    function navigateTo(sectionId) {
        if ((sectionId === 'inventario' || sectionId === 'configuracion') && currentUserRole !== 'admin') {
            showToast('No tienes permiso para acceder a esta sección.', 'error');
            return; // Block navigation
        }
        
        currentSection = sectionId;
        sections.forEach(s => s.classList.remove('active'));
        document.getElementById(sectionId)?.classList.add('active');

        navLinks.forEach(l => {
            l.classList.remove('active');
            if (l.getAttribute('data-section') === sectionId) {
                l.classList.add('active');
            }
        });
        
        floatingCartBtn.style.display = sectionId === 'venta' ? 'flex' : 'none';

        switch (sectionId) {
            case 'dashboard': loadDashboardData(); break;
            case 'venta':
                renderProductsForSale();
                renderCategoryFilters();
                document.getElementById('sales-search-input').value = '';
                break;
            case 'inventario':
                document.getElementById('inventory-search-input').value = '';
                renderProductsForInventory();
                break;
            case 'caja': loadCashManagementData(); break;
            case 'reportes': setDefaultReportDates(); break;
            case 'configuracion': loadWorkerSettings(); break;
        }
    }

    // --- DASHBOARD ---
    async function loadDashboardData() {
        // Use the exact same logic as Reports: 00:00:00 to 23:59:59
        // This unified date logic prevents the "Report Sum different from Dashboard" error
        const { start, end } = getDayRange(new Date());

        // Query database for ALL sales in this range. 
        // We do NOT rely on running totals in variables which can get out of sync.
        const salesToday = await db.sales.where('fecha').between(start, end, true, true).toArray();
        
        // Calculate from scratch - This solves the "Double Counting" or "Not Deducting" error.
        // Even if a sale was deleted, it won't be in 'salesToday', so the sum is always correct.
        const totalSales = salesToday.reduce((sum, sale) => sum + sale.total, 0);
        const totalProfit = salesToday.reduce((sum, sale) => sum + sale.gananciaTotal, 0);
        
        // Worker Pay Logic with Fixed Salary vs Percentage
        const calculatedWorkerPayTotal = salesToday.reduce((sum, sale) => sum + (sale.pagoTrabajador || 0), 0);
        
        // Determine what to show
        let finalWorkerPay = 0;
        let workerPayDetail = "";
        
        if (calculatedWorkerPayTotal > workerFixedSalary) {
             finalWorkerPay = calculatedWorkerPayTotal;
             workerPayDetail = `Superó el salario fijo (${formatCurrency(workerFixedSalary)})`;
        } else {
             finalWorkerPay = workerFixedSalary;
             // If fixed salary is 0, just show the percentage amount
             if (workerFixedSalary === 0) {
                 finalWorkerPay = calculatedWorkerPayTotal;
                 workerPayDetail = "";
             } else {
                 workerPayDetail = `Generado por %: ${formatCurrency(calculatedWorkerPayTotal)}`;
             }
        }
        
        const totalTransfers = salesToday.filter(s => s.paymentMethod === 'Transferencia').reduce((sum, s) => sum + s.total, 0);

        document.getElementById('dashboard-total-sales').textContent = formatCurrency(totalSales);
        document.getElementById('dashboard-total-profit').textContent = formatCurrency(totalProfit);
        
        document.getElementById('dashboard-worker-pay').textContent = formatCurrency(finalWorkerPay);
        document.getElementById('dashboard-worker-pay-detail').textContent = workerPayDetail;
        
        document.getElementById('dashboard-total-transfers').textContent = formatCurrency(totalTransfers);
        document.getElementById('dashboard-transactions').textContent = salesToday.length;
        
        await renderWeeklySalesChart();
    }
    
    async function renderWeeklySalesChart() {
        const salesByDay = {};
        for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const dayLabel = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' });
            salesByDay[dayLabel] = 0;
        }
        
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
        sevenDaysAgo.setHours(0,0,0,0);

        const sales = await db.sales.where('fecha').aboveOrEqual(sevenDaysAgo).toArray();
        sales.forEach(sale => {
            const dayLabel = sale.fecha.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' });
            if(salesByDay.hasOwnProperty(dayLabel)) {
                salesByDay[dayLabel] += sale.total;
            }
        });

        const chartCanvas = document.getElementById('weekly-sales-chart');
        if (weeklySalesChart) weeklySalesChart.destroy();
        weeklySalesChart = new Chart(chartCanvas, {
            type: 'line',
            data: {
                labels: Object.keys(salesByDay),
                datasets: [{
                    label: 'Ventas',
                    data: Object.values(salesByDay),
                    backgroundColor: 'rgba(13, 110, 253, 0.1)',
                    borderColor: 'rgba(13, 110, 253, 1)',
                    borderWidth: 2,
                    tension: 0.3,
                    fill: true
                }]
            },
        });
        updateChartThemes();
    }


    // --- PRODUCT MANAGEMENT ---
    async function renderProductsForInventory(searchTerm = '') {
        const productGrid = document.getElementById('product-grid-inventory');
        const allProducts = await db.products.orderBy('nombre').toArray();
        
        let filteredProducts = allProducts;
        if (searchTerm) {
            filteredProducts = allProducts.filter(p => p.nombre.toLowerCase().includes(searchTerm.toLowerCase()));
        }

        productGrid.innerHTML = '';
        if (filteredProducts.length === 0) {
            productGrid.innerHTML = `<p class="text-muted col-12">${searchTerm ? 'No se encontraron productos que coincidan con la búsqueda.' : 'No hay productos en el inventario.'}</p>`;
            return;
        }
        filteredProducts.forEach(product => productGrid.appendChild(createProductCard(product, false)));
    }

    async function renderProductsForSale(category = 'Todos', searchTerm = '') {
        const productGrid = document.getElementById('product-grid-sales');
        productGrid.innerHTML = '';
        let query = category !== 'Todos' ? db.products.where('categoria').equalsIgnoreCase(category) : db.products;
        let products = await query.toArray();
        if (searchTerm) {
            products = products.filter(p => p.nombre.toLowerCase().includes(searchTerm.toLowerCase()));
        }
        if (products.length === 0) {
            productGrid.innerHTML = '<p class="text-muted col-12">No se encontraron productos.</p>';
            return;
        }
        products.sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach(product => productGrid.appendChild(createProductCard(product, true)));
    }

    function createProductCard(product, isSaleMode) {
        const col = document.createElement('div');
        col.className = 'col-12 col-sm-6 col-md-4 col-lg-3';
        const card = document.createElement('div');
        card.className = 'card h-100 product-card shadow-sm';
        card.dataset.productId = product.id;

        if (isSaleMode) {
            card.addEventListener('click', (e) => {
                const target = e.target.closest('.product-card');
                if (target) addProductToCart(product.id, target);
            });
        }

        const cardBody = document.createElement('div');
        cardBody.className = 'card-body text-center d-flex flex-column';
        cardBody.innerHTML = `
            <h5 class="card-title">${product.nombre}</h5>
            <p class="card-text text-primary fw-bold fs-5">${formatCurrency(product.precioVenta)}</p>
            <p class="card-text text-muted mt-auto">Stock: ${product.cantidad}</p>
        `;

        if (!isSaleMode && currentUserRole === 'admin') {
            const actions = document.createElement('div');
            actions.className = 'product-card-actions';
            actions.innerHTML = `
                <button class="btn btn-info btn-sm history-btn" title="Historial de Stock"><i class="bi bi-clock-history"></i></button>
                <button class="btn btn-warning btn-sm edit-btn" title="Editar"><i class="bi bi-pencil-fill"></i></button>
                <button class="btn btn-danger btn-sm delete-btn" title="Eliminar"><i class="bi bi-trash-fill"></i></button>
            `;
            actions.querySelector('.history-btn').addEventListener('click', (e) => { e.stopPropagation(); showStockHistory(product.id); });
            actions.querySelector('.edit-btn').addEventListener('click', (e) => { e.stopPropagation(); openProductModalForEdit(product.id); });
            actions.querySelector('.delete-btn').addEventListener('click', (e) => { e.stopPropagation(); deleteProduct(product.id, product.nombre); });
            card.appendChild(actions);
        }
        
        card.appendChild(cardBody);
        col.appendChild(card);
        return col;
    }
    
    async function saveProduct(e) {
        e.preventDefault();
        const id = document.getElementById('product-id').value;
        // Strict type conversion and validation
        const newQuantity = parseInt(document.getElementById('product-quantity').value, 10);
        const precioCompra = parseFloat(document.getElementById('precio-compra').value);
        const precioVenta = parseFloat(document.getElementById('precio-venta').value);
        
        if (isNaN(newQuantity) || newQuantity < 0) {
            showToast('La cantidad no puede ser negativa.', 'error');
            return;
        }
        if (isNaN(precioCompra) || precioCompra < 0 || isNaN(precioVenta) || precioVenta < 0) {
            showToast('Los precios no pueden ser negativos.', 'error');
            return;
        }

        const productData = {
            nombre: document.getElementById('product-name').value.trim(),
            categoria: document.getElementById('product-category').value,
            precioCompra: precioCompra,
            precioVenta: precioVenta,
            cantidad: newQuantity,
        };

        try {
            if (id) {
                const existingProduct = await db.products.get(parseInt(id));
                const quantityChange = newQuantity - existingProduct.cantidad;
                if (quantityChange !== 0) {
                    await logStockMovement(existingProduct.id, 'Ajuste Manual', quantityChange, 'Edición de producto', newQuantity);
                }
                await db.products.update(parseInt(id, 10), productData);
                showToast('Producto actualizado exitosamente');
            } else {
                const newId = await db.products.add(productData);
                await logStockMovement(newId, 'Creación', newQuantity, 'Producto nuevo', newQuantity);
                showToast('Producto añadido exitosamente');
            }
            productModal.hide();
            // Reload global data to ensure dashboard inventory stats (if any) are correct
            await refreshGlobalData();
            navigateTo(currentSection);
        } catch (error) {
            console.error('Error saving product:', error);
            showToast('Error al guardar el producto', 'error');
        }
    }
    
    async function deleteProduct(id, name) {
        showConfirmation(`¿Estás seguro de que quieres eliminar "${name}"? Esta acción no se puede deshacer.`, async () => {
            try {
                await db.products.delete(id);
                // Optional: also delete stock movements for this product to clean up
                await db.stockMovements.where('productId').equals(id).delete();
                showToast('Producto eliminado');
                navigateTo('inventario');
            } catch (error) {
                console.error('Error deleting product:', error);
                showToast('Error al eliminar producto', 'error');
            }
        });
    }

    function openProductModalForCreate() {
        document.getElementById('product-form').reset();
        document.getElementById('product-id').value = '';
        document.getElementById('productModalLabel').textContent = 'Añadir Producto';
        populateCategoryDropdown();
    }
    
    async function openProductModalForEdit(id) {
        const product = await db.products.get(id);
        if (product) {
            document.getElementById('product-id').value = product.id;
            document.getElementById('product-name').value = product.nombre;
            document.getElementById('precio-compra').value = product.precioCompra;
            document.getElementById('precio-venta').value = product.precioVenta;
            document.getElementById('product-quantity').value = product.cantidad;
            document.getElementById('productModalLabel').textContent = 'Editar Producto';
            await populateCategoryDropdown(product.categoria);
            productModal.show();
        }
    }
    
    // --- CATEGORY MANAGEMENT ---
    async function populateCategoryDropdown(selectedCategory) {
        const select = document.getElementById('product-category');
        select.innerHTML = '';
        const categories = await db.categories.orderBy('nombre').toArray();
        categories.forEach(cat => {
            const option = document.createElement('option');
            option.value = cat.nombre;
            option.textContent = cat.nombre;
            option.selected = cat.nombre === selectedCategory;
            select.appendChild(option);
        });
    }
    
    async function addNewCategory() {
        const categoryName = prompt("Introduce el nombre de la nueva categoría:");
        if (categoryName && categoryName.trim() !== "") {
            try {
                await db.categories.add({ nombre: categoryName.trim() });
                showToast(`Categoría "${categoryName}" añadida.`);
                await populateCategoryDropdown(categoryName.trim());
                if(currentSection === 'venta') await renderCategoryFilters();
            } catch (error) {
                console.error("Error adding category:", error);
                showToast("Esa categoría ya existe.", "error");
            }
        }
    }

    async function renderCategoryFilters() {
        const container = document.getElementById('category-filters-sales');
        container.innerHTML = '';
        const categories = await db.categories.orderBy('nombre').toArray();
        const allCategories = ['Todos', ...categories.map(c => c.nombre)];
        allCategories.forEach(category => {
            const btn = document.createElement('button');
            btn.className = 'btn btn-sm category-filter-btn';
            btn.textContent = category;
            btn.dataset.category = category;
            if (category === 'Todos') btn.classList.add('active');
            btn.addEventListener('click', () => {
                container.querySelectorAll('.category-filter-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                renderProductsForSale(category, document.getElementById('sales-search-input').value);
            });
            container.appendChild(btn);
        });
    }

    // --- SALES & CART ---
    async function addProductToCart(productId, cardElement) {
        const product = await db.products.get(productId);
        if (product.cantidad <= 0) {
            showToast('Producto sin stock', 'error');
            return;
        }

        const cartItem = cart.find(item => item.id === productId);
        if (cartItem) {
            if (cartItem.cantidad < product.cantidad) {
                cartItem.cantidad++;
            } else {
                showToast('No puedes añadir más de la cantidad en stock', 'error');
            }
        } else {
            cart.push({ ...product, cantidad: 1 });
        }
        
        if (cardElement) animateFlyToCart(cardElement);
        renderCart();
    }
    
    function animateFlyToCart(cardElement) {
        const cardRect = cardElement.getBoundingClientRect();
        const flyEl = document.createElement('div');
        flyEl.className = 'fly-to-cart';
        flyEl.textContent = '+1';
        document.body.appendChild(flyEl);

        const cartIcon = document.getElementById('floating-cart-btn');
        const cartRect = cartIcon.getBoundingClientRect();

        flyEl.style.left = `${cardRect.left + cardRect.width / 2}px`;
        flyEl.style.top = `${cardRect.top + cardRect.height / 2}px`;

        requestAnimationFrame(() => {
            flyEl.style.left = `${cartRect.left + cartRect.width / 2}px`;
            flyEl.style.top = `${cartRect.top + cartRect.height / 2}px`;
            flyEl.style.transform = 'scale(0.1)';
            flyEl.style.opacity = '0';
        });

        setTimeout(() => {
            document.body.removeChild(flyEl);
        }, 600);
    }

    function renderCart() {
        const cartItemsContainer = document.getElementById('cart-items');
        cartItemsContainer.innerHTML = '';
        
        const badge = document.getElementById('floating-cart-badge');
        badge.textContent = cart.reduce((sum, item) => sum + item.cantidad, 0);

        if (cart.length === 0) {
            cartItemsContainer.innerHTML = '<p class="text-muted">El carrito está vacío.</p>';
            document.getElementById('cart-total').textContent = formatCurrency(0);
            return;
        }

        const table = document.createElement('table');
        table.className = 'table table-sm align-middle';
        table.innerHTML = `
            <thead><tr><th>Producto</th><th>Cant.</th><th>Total</th><th></th></tr></thead>
            <tbody></tbody>
        `;
        const tbody = table.querySelector('tbody');
        let total = 0;
        cart.forEach(item => {
            const tr = document.createElement('tr');
            const itemTotal = item.cantidad * item.precioVenta;
            total += itemTotal;
            tr.innerHTML = `
                <td>${item.nombre}</td>
                <td><input type="number" value="${item.cantidad}" min="1" class="form-control form-control-sm cart-quantity-input" data-id="${item.id}"></td>
                <td>${formatCurrency(itemTotal)}</td>
                <td><button class="btn btn-danger btn-sm py-0 px-1" data-id="${item.id}"><i class="bi bi-x-lg"></i></button></td>
            `;
            tr.querySelector('.cart-quantity-input').addEventListener('change', (e) => updateCartItemQuantity(item.id, parseInt(e.target.value)));
            tr.querySelector('button').addEventListener('click', () => removeCartItem(item.id));
            tbody.appendChild(tr);
        });

        cartItemsContainer.appendChild(table);
        document.getElementById('cart-total').textContent = formatCurrency(total);
    }

    async function updateCartItemQuantity(productId, newQuantity) {
        // Fetch fresh product data from DB to ensure accurate stock check
        const product = await db.products.get(productId);
        if(!product) {
            showToast('Producto no encontrado en la base de datos', 'error');
            removeCartItem(productId);
            return;
        }

        const cartItem = cart.find(item => item.id === productId);
        if (!cartItem) return;

        if (newQuantity > product.cantidad) {
            showToast(`Solo quedan ${product.cantidad} en stock`, 'error');
            newQuantity = product.cantidad;
        }
        if (newQuantity < 1) newQuantity = 1;

        cartItem.cantidad = newQuantity;
        renderCart();
    }
    
    function removeCartItem(productId) {
        cart = cart.filter(item => item.id !== productId);
        renderCart();
    }

    function promptForPaymentMethod() {
        if (cart.length === 0) {
            showToast('El carrito está vacío', 'error');
            return;
        }
        if (mobileCartModal) mobileCartModal.hide();
        paymentModal.show();
    }

    async function processSale(paymentMethod) {
        // Prevention of Double-Click / Double-Submission
        if (isProcessingSale) return; 
        isProcessingSale = true;
        
        paymentModal.hide();
        if (cart.length === 0) {
            isProcessingSale = false;
            return;
        }
        
        if (paymentMethod === 'Efectivo' && !currentCashSession) {
            showToast('No hay una caja abierta. Por favor, abre la caja para procesar ventas en efectivo.', 'error');
            isProcessingSale = false;
            return;
        }

        let saleId;
        try {
            // CRITICAL: Using a Transaction ensures "All or Nothing". 
            // If stock deduction fails for ONE item, the ENTIRE sale is cancelled (rolled back).
            await db.transaction('rw', db.products, db.sales, db.stockMovements, async () => {
                const saleTotal = cart.reduce((sum, item) => sum + (item.cantidad * item.precioVenta), 0);
                const saleProfit = cart.reduce((sum, item) => sum + (item.cantidad * (item.precioVenta - item.precioCompra)), 0);
                
                // Use dynamic worker percentage from settings
                const workerPayRate = workerPercentage / 100;
                const workerPay = saleProfit * workerPayRate;

                // STRICT STOCK DEDUCTION
                for (const item of cart) {
                    // We fetch the current state of the product inside the transaction lock
                    const productInDb = await db.products.get(item.id);
                    
                    if (!productInDb) {
                        throw new Error(`El producto "${item.nombre}" ha sido eliminado del inventario. Venta cancelada.`);
                    }
                    
                    if (productInDb.cantidad < item.cantidad) {
                        throw new Error(`Stock insuficiente para "${item.nombre}". Stock real: ${productInDb.cantidad}. Venta cancelada.`);
                    }

                    // Update stock
                    const newStock = productInDb.cantidad - item.cantidad;
                    await db.products.update(item.id, { cantidad: newStock });
                }

                // If we reached here, ALL products exist and have stock. Now we record the sale.
                const sale = {
                    fecha: new Date(), total: saleTotal, gananciaTotal: saleProfit, pagoTrabajador: workerPay,
                    paymentMethod: paymentMethod, items: cart.map(i => ({ id: i.id, nombre: i.nombre, cantidad: i.cantidad, precioVenta: i.precioVenta }))
                };
                saleId = await db.sales.add(sale);
                
                // Log stock movements
                for (const item of cart) {
                    // We can safely get the product again or assume the math holds true because we are in a transaction
                    const product = await db.products.get(item.id); 
                    await logStockMovement(item.id, 'Venta', -item.cantidad, `Venta ID: ${saleId}`, product.cantidad);
                }
                
                // Only show receipt if DB transaction succeeds
                showReceiptModal(saleId, sale);
            });
            
            // UI Cleanup after successful transaction
            cart = [];
            renderCart();
            
            // Critical: Refresh global counters (dashboard, cash) immediately after DB transaction success
            // This ensures that even if the user moves quickly, the dashboard reflects the new data
            await refreshGlobalData();
            
            if (currentSection === 'venta' || currentSection === 'inventario') navigateTo(currentSection);
            showToast('Venta finalizada exitosamente');
        } catch (error) {
            console.error('Error finalizing sale:', error);
            // This error message comes from the validation checks above
            showToast(`${error.message}`, 'error');
        } finally {
            isProcessingSale = false;
        }
    }
    
    async function deleteSale(saleId) {
        showConfirmation('¿Anular esta venta? El stock será restaurado y el dinero descontado.', async () => {
             try {
                await db.transaction('rw', db.sales, db.products, db.stockMovements, async () => {
                    const sale = await db.sales.get(saleId);
                    if (!sale) throw new Error("Venta no encontrada");
                    
                    for (const item of sale.items) {
                        const product = await db.products.get(item.id);
                        
                        if(product) {
                             // Product exists, restore stock
                             const newStock = (product.cantidad || 0) + item.cantidad;
                             await db.products.update(item.id, { cantidad: newStock });
                             await logStockMovement(item.id, 'Anulación', item.cantidad, `Anulación Venta ID: ${saleId}`, newStock);
                        } else {
                            // Product was deleted from inventory database. 
                            // We still proceed with deleting the sale so the money balances are correct,
                            // but we cannot restore stock to a non-existent product.
                            console.warn(`Producto ID ${item.id} no encontrado. No se pudo restaurar el stock, pero se eliminará la venta.`);
                        }
                    }
                    await db.sales.delete(saleId);
                });
                
                // FORCE update of all global totals immediately
                // This solves the issue where deleting a cash sale didn't update the dashboard/cashbox immediately
                await refreshGlobalData();
                
                showToast('Venta anulada correctamente. Dashboard y Caja actualizados.');
                
                // Update UI for current section specifically
                if (currentSection === 'reportes') generateReport();
                else navigateTo(currentSection);
            } catch (error) {
                console.error("Error deleting sale: ", error);
                showToast("Error al anular la venta.", "error");
            }
        });
    }

    // --- CASH MANAGEMENT ---
    async function loadCurrentCashSession() {
        currentCashSession = await db.cashSessions.where('status').equals('open').first();
    }
    
    async function loadCashManagementData() {
        const container = document.getElementById('cash-management-content');
        await loadCurrentCashSession();

        if (currentCashSession) {
            const movements = await db.cashMovements.where('sessionId').equals(currentCashSession.id).toArray();
            
            // Calculate cash sales strictly from the database based on the session start time
            // This ensures that if a sale is deleted, it disappears from here too.
            const salesInCash = await db.sales
                .where('fecha').aboveOrEqual(currentCashSession.startDate)
                .filter(sale => sale.paymentMethod === 'Efectivo')
                .toArray();
            
            const totalCashSales = salesInCash.reduce((sum, sale) => sum + sale.total, 0);
            const totalIn = movements.filter(m => m.type === 'in').reduce((sum, m) => sum + m.amount, 0);
            const totalOut = movements.filter(m => m.type === 'out').reduce((sum, m) => sum + m.amount, 0);
            
            // Dynamic calculation of expected amount
            const expectedCash = currentCashSession.startAmount + totalCashSales + totalIn - totalOut;

            container.innerHTML = `
                <div class="card shadow-sm">
                    <div class="card-body">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <h4 class="mb-0">Caja Abierta</h4>
                            <span class="badge bg-success fs-6">Abierta</span>
                        </div>
                        <p><strong>Abierta desde:</strong> ${currentCashSession.startDate.toLocaleString('es-ES')}</p>
                        <p><strong>Monto Inicial:</strong> ${formatCurrency(currentCashSession.startAmount)}</p>
                        <h4 class="mt-4">Total Esperado en Caja: <span class="text-primary">${formatCurrency(expectedCash)}</span></h4>
                        <div class="d-flex gap-2 mt-4">
                            <button id="add-movement-btn" class="btn btn-outline-primary">Añadir Movimiento</button>
                            <button id="close-cash-btn" class="btn btn-danger">Cerrar Caja</button>
                        </div>
                    </div>
                </div>
                <div class="card shadow-sm mt-4">
                    <div class="card-header"><h5 class="mb-0">Movimientos Recientes</h5></div>
                    <div class="card-body" id="movements-list"></div>
                </div>
            `;
            renderMovements(movements);
            document.getElementById('add-movement-btn').addEventListener('click', openAddMovementModal);
            document.getElementById('close-cash-btn').addEventListener('click', openCloseCashModal);
        } else {
            container.innerHTML = `
                <div class="text-center p-5 border rounded bg-light">
                    <h4>La caja está cerrada</h4>
                    <p>Necesitas abrir la caja para registrar ventas en efectivo y movimientos.</p>
                    <button id="open-cash-btn" class="btn btn-primary btn-lg">Abrir Caja</button>
                </div>
            `;
            document.getElementById('open-cash-btn').addEventListener('click', openStartCashModal);
        }
    }

    function renderMovements(movements) {
        const list = document.getElementById('movements-list');
        if (movements.length === 0) {
            list.innerHTML = '<p class="text-muted">No hay movimientos registrados en esta sesión.</p>';
            return;
        }
        list.innerHTML = `
            <ul class="list-group">
            ${movements.reverse().map(m => `
                <li class="list-group-item d-flex justify-content-between align-items-center">
                    <div>
                        <i class="bi bi-arrow-${m.type === 'in' ? 'up' : 'down'}-circle-fill text-${m.type === 'in' ? 'success' : 'danger'} me-2"></i>
                        <strong>${m.description}</strong>
                        <small class="d-block text-muted">${m.date.toLocaleTimeString('es-ES')}</small>
                    </div>
                    <span class="fw-bold text-${m.type === 'in' ? 'success' : 'danger'}">${m.type === 'in' ? '+' : '-'}${formatCurrency(m.amount)}</span>
                </li>
            `).join('')}
            </ul>
        `;
    }
    
    function openStartCashModal() {
        document.getElementById('cashModalLabel').textContent = 'Abrir Caja';
        document.getElementById('cashModalBody').innerHTML = `
            <form id="start-cash-form">
                <div class="mb-3">
                    <label for="start-amount" class="form-label">Monto inicial en caja</label>
                    <input type="number" id="start-amount" class="form-control" min="0" step="0.01" required>
                </div>
                <div class="d-grid">
                    <button type="submit" class="btn btn-primary">Iniciar Sesión</button>
                </div>
            </form>
        `;
        cashModal.show();
        document.getElementById('start-cash-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const startAmount = parseFloat(document.getElementById('start-amount').value);
            await db.cashSessions.add({
                startDate: new Date(),
                startAmount: startAmount,
                status: 'open'
            });
            cashModal.hide();
            showToast('Caja abierta exitosamente');
            await refreshGlobalData();
        });
    }

    function openAddMovementModal() {
        document.getElementById('cashModalLabel').textContent = 'Añadir Movimiento de Caja';
        document.getElementById('cashModalBody').innerHTML = `
            <form id="add-movement-form">
                <div class="mb-3">
                    <label class="form-label">Tipo de Movimiento</label>
                    <div>
                        <input type="radio" class="btn-check" name="movement-type" id="type-in" value="in" checked>
                        <label class="btn btn-outline-success" for="type-in">Entrada</label>
                        <input type="radio" class="btn-check" name="movement-type" id="type-out" value="out">
                        <label class="btn btn-outline-danger" for="type-out">Salida</label>
                    </div>
                </div>
                <div class="mb-3">
                    <label for="movement-amount" class="form-label">Monto</label>
                    <input type="number" id="movement-amount" class="form-control" min="0.01" step="0.01" required>
                </div>
                 <div class="mb-3">
                    <label for="movement-description" class="form-label">Descripción</label>
                    <input type="text" id="movement-description" class="form-control" required>
                </div>
                <div class="d-grid">
                    <button type="submit" class="btn btn-primary">Guardar Movimiento</button>
                </div>
            </form>
        `;
        cashModal.show();
        document.getElementById('add-movement-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const movement = {
                sessionId: currentCashSession.id,
                type: document.querySelector('input[name="movement-type"]:checked').value,
                amount: parseFloat(document.getElementById('movement-amount').value),
                description: document.getElementById('movement-description').value.trim(),
                date: new Date()
            };
            await db.cashMovements.add(movement);
            cashModal.hide();
            showToast('Movimiento registrado');
            await refreshGlobalData();
        });
    }

    async function openCloseCashModal() {
        const movements = await db.cashMovements.where('sessionId').equals(currentCashSession.id).toArray();
        // Recalculate specifically for closing logic to be 100% accurate with DB
        const salesInCash = await db.sales.where('fecha').aboveOrEqual(currentCashSession.startDate).and(s => s.paymentMethod === 'Efectivo').toArray();
        const totalCashSales = salesInCash.reduce((sum, sale) => sum + sale.total, 0);
        const totalIn = movements.filter(m => m.type === 'in').reduce((sum, m) => sum + m.amount, 0);
        const totalOut = movements.filter(m => m.type === 'out').reduce((sum, m) => sum + m.amount, 0);
        const expectedCash = currentCashSession.startAmount + totalCashSales + totalIn - totalOut;

        document.getElementById('cashModalLabel').textContent = 'Cerrar Caja';
        document.getElementById('cashModalBody').innerHTML = `
            <form id="close-cash-form">
                <h5>Resumen de Caja</h5>
                <ul class="list-group mb-3">
                    <li class="list-group-item d-flex justify-content-between"><span>Monto Inicial</span> <strong>${formatCurrency(currentCashSession.startAmount)}</strong></li>
                    <li class="list-group-item d-flex justify-content-between"><span>+ Ventas en Efectivo</span> <span class="text-success">${formatCurrency(totalCashSales)}</span></li>
                    <li class="list-group-item d-flex justify-content-between"><span>+ Entradas</span> <span class="text-success">${formatCurrency(totalIn)}</span></li>
                    <li class="list-group-item d-flex justify-content-between"><span>- Salidas</span> <span class="text-danger">${formatCurrency(totalOut)}</span></li>
                    <li class="list-group-item d-flex justify-content-between"><h5>Total Esperado</h5> <h5>${formatCurrency(expectedCash)}</h5></li>
                </ul>
                <div class="mb-3">
                    <label for="end-amount" class="form-label">Monto final contado en caja</label>
                    <input type="number" id="end-amount" class="form-control" min="0" step="0.01" required>
                </div>
                 <div id="difference-display" class="alert mt-3" role="alert" style="display:none;"></div>
                <div class="d-grid">
                    <button type="submit" class="btn btn-danger">Confirmar y Cerrar Caja</button>
                </div>
            </form>
        `;
        cashModal.show();
        
        const endAmountInput = document.getElementById('end-amount');
        const differenceDisplay = document.getElementById('difference-display');
        endAmountInput.addEventListener('input', () => {
            const endAmount = parseFloat(endAmountInput.value) || 0;
            const difference = endAmount - expectedCash;
            differenceDisplay.style.display = 'block';
            if (Math.abs(difference) < 0.01) {
                differenceDisplay.className = 'alert alert-success';
                differenceDisplay.textContent = `Balance Correcto.`;
            } else if (difference > 0) {
                differenceDisplay.className = 'alert alert-warning';
                differenceDisplay.textContent = `Sobrante: ${formatCurrency(difference)}`;
            } else {
                 differenceDisplay.className = 'alert alert-danger';
                differenceDisplay.textContent = `Faltante: ${formatCurrency(Math.abs(difference))}`;
            }
        });
        
        document.getElementById('close-cash-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const endAmount = parseFloat(document.getElementById('end-amount').value);
            await db.cashSessions.update(currentCashSession.id, {
                endDate: new Date(),
                endAmount: endAmount,
                expectedAmount: expectedCash,
                status: 'closed'
            });
            currentCashSession = null;
            cashModal.hide();
            showToast('Caja cerrada exitosamente');
            await refreshGlobalData();
        });
    }

    // --- REPORTS ---
    function setDefaultReportDates() {
        const today = new Date().toISOString().split('T')[0];
        document.getElementById('report-start-date').value = today;
        document.getElementById('report-end-date').value = today;
    }
    
    async function generateReport() {
        const startDateInput = document.getElementById('report-start-date').value;
        const endDateInput = document.getElementById('report-end-date').value;
        const paymentMethod = document.getElementById('report-payment-method').value;

        if (!startDateInput || !endDateInput) {
            showToast('Por favor, selecciona un rango de fechas', 'error');
            return;
        }
        
        const startDate = new Date(startDateInput + 'T00:00:00');
        const endDate = new Date(endDateInput + 'T23:59:59');

        // Use .between with includeUpper=true to ensure full day coverage
        let salesQuery = db.sales.where('fecha').between(startDate, endDate, true, true);
        if (paymentMethod !== 'Todos') {
            salesQuery = salesQuery.and(sale => sale.paymentMethod === paymentMethod);
        }
        const sales = await salesQuery.toArray();
        
        renderChart(sales);
        renderCategoryChart(sales);
        renderSalesDetails(sales);
        renderTopSellingProducts(sales);
    }
    
    function renderChart(sales) {
        const salesByDay = {};
        sales.forEach(sale => {
            const day = sale.fecha.toLocaleDateString('es-ES');
            salesByDay[day] = (salesByDay[day] || 0) + sale.total;
        });

        const chartCanvas = document.getElementById('sales-chart');
        if (salesChart) salesChart.destroy();
        salesChart = new Chart(chartCanvas, {
            type: 'bar',
            data: {
                labels: Object.keys(salesByDay),
                datasets: [{
                    label: 'Ventas Totales',
                    data: Object.values(salesByDay),
                    backgroundColor: 'rgba(13, 110, 253, 0.5)',
                    borderColor: 'rgba(13, 110, 253, 1)',
                    borderWidth: 1
                }]
            },
        });
        updateChartThemes();
    }
    
    async function renderCategoryChart(sales) {
        const allProducts = await db.products.toArray();
        const productCategoryMap = new Map(allProducts.map(p => [p.id, p.categoria]));
        const salesByCategory = {};
        for (const sale of sales) {
            for (const item of sale.items) {
                const category = productCategoryMap.get(item.id) || 'Sin Categoría';
                salesByCategory[category] = (salesByCategory[category] || 0) + (item.cantidad * item.precioVenta);
            }
        }
        
        const labels = Object.keys(salesByCategory);
        const data = Object.values(salesByCategory);
        const backgroundColors = labels.map((_, i) => `hsl(${i * (360 / labels.length)}, 70%, 60%)`);

        if (categorySalesChart) categorySalesChart.destroy();
        categorySalesChart = new Chart(document.getElementById('category-sales-chart'), {
            type: 'pie',
            data: {
                labels, data,
                datasets: [{ data, backgroundColor: backgroundColors, hoverOffset: 4 }]
            },
            options: { responsive: true, plugins: { legend: { position: 'top' } } }
        });
        updateChartThemes();
    }

    function renderSalesDetails(sales) {
        const container = document.getElementById('sales-list-details');
        if (sales.length === 0) {
            container.innerHTML = '<p class="text-muted">No se encontraron ventas en este rango.</p>';
            return;
        }
        container.innerHTML = `
            <div class="table-responsive">
            <table class="table table-striped table-hover">
            <thead>
                <tr>
                    <th>ID</th><th>Fecha</th><th>Productos</th><th>Total</th><th>Ganancia</th><th>Pago Trab.</th><th>Método</th><th>Acción</th>
                </tr>
            </thead>
            <tbody>
                ${sales.reverse().map(sale => `
                    <tr>
                        <td>${sale.id}</td>
                        <td>${sale.fecha.toLocaleString('es-ES')}</td>
                        <td>${sale.items.map(i => `${i.nombre} (x${i.cantidad})`).join(', ')}</td>
                        <td>${formatCurrency(sale.total)}</td>
                        <td>${formatCurrency(sale.gananciaTotal)}</td>
                        <td>${formatCurrency(sale.pagoTrabajador || 0)}</td>
                        <td><span class="badge bg-${sale.paymentMethod === 'Efectivo' ? 'success' : 'info'}">${sale.paymentMethod || 'N/A'}</span></td>
                        <td><button class="btn btn-danger btn-sm" onclick="deleteSaleWithId(${sale.id})"><i class="bi bi-trash"></i></button></td>
                    </tr>
                `).join('')}
            </tbody>
            </table>
            </div>
        `;
    }
    window.deleteSaleWithId = (id) => deleteSale(id);

    async function renderTopSellingProducts(sales) {
        const container = document.getElementById('top-selling-products');
        if (sales.length === 0) {
            container.innerHTML = '<p class="text-muted">No hay datos de ventas para mostrar.</p>';
            return;
        }
        
        const productQuantities = {};
        sales.forEach(sale => {
            sale.items.forEach(item => {
                productQuantities[item.id] = (productQuantities[item.id] || 0) + item.cantidad;
            });
        });
        
        const sortedProducts = Object.entries(productQuantities).sort((a, b) => b[1] - a[1]).slice(0, 10);
        
        if (sortedProducts.length === 0) {
            container.innerHTML = '<p class="text-muted">No se vendieron productos en este rango.</p>';
            return;
        }
        
        const productDetails = await db.products.where('id').anyOf(sortedProducts.map(p => parseInt(p[0]))).toArray();
        const productMap = new Map(productDetails.map(p => [p.id, p.nombre]));
        
        container.innerHTML = `
            <div class="table-responsive">
            <table class="table table-sm">
                <thead><tr><th>#</th><th>Producto</th><th>Unidades Vendidas</th></tr></thead>
                <tbody>
                    ${sortedProducts.map((p, index) => `
                        <tr>
                            <td>${index + 1}</td>
                            <td>${productMap.get(parseInt(p[0])) || 'Producto Eliminado'}</td>
                            <td>${p[1]}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            </div>
        `;
    }

    // --- IMPORT / EXPORT / BACKUP ---
    async function handleProductImport(event) {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (e) => {
            const text = e.target.result;
            const lines = text.split('\n').filter(line => line.trim() !== '');
            if (lines.length <= 1) {
                 showToast('El archivo CSV está vacío o solo contiene la cabecera.', 'error');
                 return;
            }
            // Skip header: nombre,categoria,precioCompra,precioVenta,cantidad
            for (let i = 1; i < lines.length; i++) {
                const [nombre, categoria, precioCompra, precioVenta, cantidad] = lines[i].split(',').map(s => s.trim());
                if (nombre && categoria && precioCompra && precioVenta && cantidad) {
                    const product = {
                        nombre, categoria,
                        precioCompra: parseFloat(precioCompra),
                        precioVenta: parseFloat(precioVenta),
                        cantidad: parseInt(cantidad, 10)
                    };
                    const newId = await db.products.add(product);
                    await logStockMovement(newId, 'Importación', product.cantidad, 'Importación CSV', product.cantidad);
                    // Ensure category exists
                    await db.categories.put({ nombre: categoria });
                }
            }
            showToast(`${lines.length - 1} productos procesados.`);
            navigateTo('inventario');
        };
        reader.readAsText(file);
        event.target.value = ''; // Reset input
    }
    
    async function exportSalesToCSV() {
        const startDate = new Date(document.getElementById('report-start-date').value + 'T00:00:00');
        const endDate = new Date(document.getElementById('report-end-date').value + 'T23:59:59');
        const sales = await db.sales.where('fecha').between(startDate, endDate).toArray();

        if (sales.length === 0) {
            showToast('No hay ventas para exportar en el rango seleccionado.', 'error');
            return;
        }

        let csvContent = "data:text/csv;charset=utf-8,";
        csvContent += "ID Venta,Fecha,Productos,Total Venta,Ganancia,Pago Trabajador,Metodo de Pago\n";

        sales.forEach(sale => {
            const productList = `"${sale.items.map(i => `${i.nombre} (x${i.cantidad})`).join('; ')}"`;
            const row = [sale.id, `"${sale.fecha.toLocaleString('es-ES')}"`, productList, sale.total, sale.gananciaTotal, sale.pagoTrabajador, sale.paymentMethod].join(',');
            csvContent += row + "\n";
        });
        
        downloadFile(csvContent, `reporte_ventas_${startDate.toISOString().split('T')[0]}_a_${endDate.toISOString().split('T')[0]}.csv`);
    }
    
    async function exportInventoryToCSV() {
        const products = await db.products.toArray();
        if (products.length === 0) {
            showToast('No hay productos en el inventario para exportar.', 'error');
            return;
        }
        let csvContent = "data:text/csv;charset=utf-8,";
        csvContent += "nombre,categoria,precioCompra,precioVenta,cantidad\n";
        products.forEach(p => {
            const row = [p.nombre, p.categoria, p.precioCompra, p.precioVenta, p.cantidad].join(',');
            csvContent += row + '\n';
        });
        downloadFile(csvContent, 'inventario_actual.csv');
    }

    async function exportDatabase() {
        try {
            const allData = {};
            for (const table of db.tables) {
                allData[table.name] = await table.toArray();
            }
            const blob = new Blob([JSON.stringify(allData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const date = new Date().toISOString().split('T')[0];
            downloadFile(url, `pos-backup-${date}.json`);
            showToast('Copia de seguridad creada exitosamente.');
        } catch(error) {
            console.error("Error creating backup:", error);
            showToast('Error al crear la copia de seguridad.', 'error');
        }
    }
    
    async function importDatabase(event) {
        const file = event.target.files[0];
        if (!file) return;

        showConfirmation('¿Restaurar desde este archivo? TODOS los datos actuales serán eliminados permanentemente.', () => {
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const data = JSON.parse(e.target.result);
                    await db.transaction('rw', db.tables, async () => {
                        for (const table of db.tables) {
                            await table.clear();
                            if (data[table.name]) {
                                // Dexie's bulkPut handles primary keys correctly
                                await table.bulkPut(data[table.name]);
                            }
                        }
                    });
                    showToast('Datos restaurados exitosamente. La aplicación se recargará.');
                    setTimeout(() => window.location.reload(), 2000);
                } catch(error) {
                    console.error("Error restoring database:", error);
                    showToast('Error al restaurar los datos. El archivo puede estar corrupto.', 'error');
                }
            };
            reader.readAsText(file);
        });
        
        event.target.value = ''; // Reset input for next time
    }

    // --- STOCK MOVEMENT ---
    async function logStockMovement(productId, type, quantityChange, reason, newStock) {
        try {
            await db.stockMovements.add({
                productId,
                date: new Date(),
                type,
                quantityChange,
                reason,
                newStock
            });
        } catch (error) {
            console.error("Failed to log stock movement:", error);
        }
    }

    async function showStockHistory(productId) {
        const product = await db.products.get(productId);
        const movements = await db.stockMovements.where('productId').equals(productId).reverse().sortBy('date');
        
        document.getElementById('stockHistoryModalLabel').textContent = `Historial de: ${product.nombre}`;
        const content = document.getElementById('stock-history-content');
        
        if (movements.length === 0) {
            content.innerHTML = '<p class="text-muted">No hay movimientos registrados para este producto.</p>';
        } else {
            content.innerHTML = `
                <div class="table-responsive">
                    <table class="table table-sm table-striped">
                        <thead>
                            <tr>
                                <th>Fecha</th>
                                <th>Tipo</th>
                                <th>Cambio</th>
                                <th>Stock Resultante</th>
                                <th>Motivo</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${movements.map(m => `
                                <tr>
                                    <td>${m.date.toLocaleString('es-ES')}</td>
                                    <td>${m.type}</td>
                                    <td class="fw-bold text-${m.quantityChange > 0 ? 'success' : 'danger'}">
                                        ${m.quantityChange > 0 ? '+' : ''}${m.quantityChange}
                                    </td>
                                    <td>${m.newStock}</td>
                                    <td>${m.reason}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `;
        }
        stockHistoryModal.show();
    }


    // --- UTILITIES ---
    function formatCurrency(amount) {
        return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(amount || 0);
    }

    function showToast(message, type = 'success') {
        Toastify({
            text: message, duration: 3000, gravity: "bottom", position: "right",
            style: { background: type === 'success' ? "linear-gradient(to right, #00b09b, #96c93d)" : "linear-gradient(to right, #ff5f6d, #ffc371)" },
        }).showToast();
    }
    
    function showConfirmation(message, callback) {
        document.getElementById('confirmationModalBody').textContent = message;
        const confirmBtn = document.getElementById('confirm-action-btn');
        const newConfirmBtn = confirmBtn.cloneNode(true);
        confirmBtn.parentNode.replaceChild(newConfirmBtn, confirmBtn);
        newConfirmBtn.addEventListener('click', () => {
            callback();
            confirmationModal.hide();
        }, { once: true });
        confirmationModal.show();
    }
    
    function showReceiptModal(saleId, sale) {
        document.getElementById('receipt-content').innerHTML = `
            <p><strong>ID de Venta:</strong> ${saleId}</p>
            <p><strong>Fecha:</strong> ${sale.fecha.toLocaleString('es-ES')}</p>
            <p><strong>Método de Pago:</strong> ${sale.paymentMethod}</p>
            <table class="table">
                <thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th class="text-end">Total</th></tr></thead>
                <tbody>${sale.items.map(item => `
                    <tr><td>${item.nombre}</td><td>${item.cantidad}</td><td>${formatCurrency(item.precioVenta)}</td><td class="text-end">${formatCurrency(item.cantidad * item.precioVenta)}</td></tr>`).join('')}
                </tbody>
                <tfoot><tr><th colspan="3" class="text-end">Total Pagado:</th><th class="text-end">${formatCurrency(sale.total)}</th></tr></tfoot>
            </table>`;
        receiptModal.show();
    }
    
    function printReceipt() {
        const receiptContent = document.getElementById('receipt-content').innerHTML;
        const printWindow = window.open('', '_blank');
        printWindow.document.write(`<html><head><title>Recibo</title>
            <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
            <style>body { font-family: monospace; } .table { width: 300px; font-size: 12px; }</style></head>
            <body><h4>Recibo</h4>${receiptContent}
            <script>window.onload = function() { window.print(); window.close(); }</script>
            </body></html>`);
        printWindow.document.close();
    }

    function downloadFile(content, fileName) {
        const link = document.createElement("a");
        link.setAttribute("href", content);
        link.setAttribute("download", fileName);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // --- APP START ---
    initializeApp();
});