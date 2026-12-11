CQ.seed(); CQ.sidebar();

    const menuItems = CQ.get('menu');
    let activeCategory = 'All';
    let searchQuery = '';

    const grid = document.getElementById('menu-grid');
    const modal = document.getElementById('item-modal');
    const form = document.getElementById('item-form');

    /* ---- item picture picker (Edit / Add modal) ---- */
    const DEFAULT_IMG = { Chicken: 'chicken.png', Pork: 'porkchop.png', Sides: 'hotdog.png', Beef: 'burgersteak.png', Drinks: 'water.png' };
    const defaultImg = c => DEFAULT_IMG[c] || 'Logo.png';
    const picPreview = document.getElementById('item-pic-preview');
    const picFile = document.getElementById('item-pic-file');
    let pendingImage = null;

    function setPreview(src) {
      picPreview.onerror = () => { picPreview.onerror = null; picPreview.src = window.NOIMG || ''; };
      picPreview.src = src;
    }

    document.getElementById('change-pic-btn').addEventListener('click', () => picFile.click());

    picFile.addEventListener('change', () => {
      const f = picFile.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          /* shrink to max 700px so it fits in browser storage */
          const s = Math.min(1, 700 / Math.max(img.width, img.height));
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * s);
          c.height = Math.round(img.height * s);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          pendingImage = c.toDataURL('image/jpeg', 0.85);
          setPreview(pendingImage);
        };
        img.onerror = () => CQ.toast('Could not read that image', true);
        img.src = reader.result;
      };
      reader.readAsDataURL(f);
    });

    document.getElementById('item-category').addEventListener('change', (e) => {
      /* when adding a new item without a custom picture, preview follows the category */
      if (parseInt(document.getElementById('edit-index').value, 10) < 0 && !pendingImage) setPreview(defaultImg(e.target.value));
    });

    function renderMenu() {
      const filtered = menuItems.filter(item => {
        const matchCat = activeCategory === 'All' || item.category === activeCategory;
        const matchSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
        return matchCat && matchSearch;
      });

      grid.innerHTML = filtered.map((item, idx) => {
        const realIndex = menuItems.indexOf(item);
        return `
          <article class="h-full bg-surface-container-lowest border border-outline-variant rounded-lg overflow-hidden flex flex-col justify-between">
            <div>
              <div class="menu-thumb relative bg-surface-container-low overflow-hidden">
                <img src="${item.image}" alt="${item.name}" class="w-full h-full object-contain">
                <span class="absolute top-3 right-3 px-2.5 py-1 rounded-full text-label-sm font-label ${item.available ? 'bg-success-container text-on-success-container' : 'bg-surface-container-highest text-on-surface-variant'}">
                  ${item.available ? 'Available' : 'Out of Stock'}
                </span>
              </div>
              <div class="p-4 flex items-start justify-between gap-3">
                <div>
                  <h2 class="font-title text-title-lg text-on-surface">${item.name}</h2>
                  <p class="font-body text-body-md text-on-surface-variant">${item.category}</p>
                </div>
                <span class="font-title text-title-lg text-primary tabular-nums">₱${item.price.toFixed(2)}</span>
              </div>
            </div>
            <footer class="px-5 py-3.5 border-t border-outline-variant bg-surface-container-low flex items-center justify-between gap-2">
              <button type="button" onclick="toggleAvailability(${realIndex})" class="font-label text-label-md text-on-surface-variant hover:text-on-surface">
                ${item.available ? 'Mark Unavailable' : 'Mark Available'}
              </button>
              <div class="flex items-center gap-2">
                <button type="button" onclick="openEdit(${realIndex})" class="px-3 py-1.5 rounded-md border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-md hover:bg-surface-container">Edit</button><button type="button" onclick="delItem(${realIndex})" class="px-3 py-1.5 rounded-md border border-outline-variant bg-surface-container-lowest text-error font-label text-label-md hover:bg-error-container">Delete</button>
              </div>
            </footer>
          </article>
        `;
      }).join('');
    }

    window.toggleAvailability = function(index) {
      menuItems[index].available = !menuItems[index].available;
      renderMenu();
    };

    window.openEdit = function(index) {
      const item = menuItems[index];
      document.getElementById('modal-title').textContent = 'Edit Menu Item';
      document.getElementById('edit-index').value = index;
      document.getElementById('item-name').value = item.name;
      document.getElementById('item-category').value = item.category;
      document.getElementById('item-price').value = item.price;
      pendingImage = null;
      picFile.value = '';
      setPreview(item.image);
      modal.classList.remove('hidden');
    };

    document.getElementById('open-add-modal').addEventListener('click', () => {
      document.getElementById('modal-title').textContent = 'Add Menu Item';
      document.getElementById('edit-index').value = -1;
      form.reset();
      pendingImage = null;
      picFile.value = '';
      setPreview(defaultImg(document.getElementById('item-category').value));
      modal.classList.remove('hidden');
    });

    ['close-modal', 'cancel-modal'].forEach(id => {
      document.getElementById(id).addEventListener('click', () => modal.classList.add('hidden'));
    });

    form.addEventListener('submit', (e) => { CQ.toast('Menu saved');
      e.preventDefault();
      const idx = parseInt(document.getElementById('edit-index').value, 10);
      const name = document.getElementById('item-name').value.trim();
      const category = document.getElementById('item-category').value;
      const price = parseFloat(document.getElementById('item-price').value) || 0;
      if (idx >= 0) {
        menuItems[idx] = { ...menuItems[idx], name, category, price, image: pendingImage || menuItems[idx].image };
      } else {
        menuItems.push({ id: Date.now(), name, category, price, available: true, image: pendingImage || defaultImg(category) });
      }
      pendingImage = null;
      modal.classList.add('hidden');
      renderMenu();
    });

    document.querySelectorAll('.category-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.category;
        document.querySelectorAll('.category-tab').forEach(b => {
          const active = b === btn;
          b.setAttribute('aria-selected', active);
          b.className = active
            ? 'category-tab px-4 py-1.5 rounded-sm bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change'
            : 'category-tab px-4 py-1.5 rounded-sm text-on-surface-variant hover:text-on-surface font-label text-label-lg transition-colors duration-state-change';
        });
        renderMenu();
      });
    });

    document.getElementById('menu-search').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderMenu();
    });

    renderMenu();
  
window.delItem = i => { if (confirm('Delete ' + menuItems[i].name + '?')) { menuItems.splice(i, 1); renderMenu(); CQ.toast('Item deleted'); } };

renderMenu = (r => () => { CQ.set('menu', menuItems); document.querySelector('[data-category="All"]').textContent = 'All (' + menuItems.length + ')'; r(); })(renderMenu);
renderMenu();