/**
  * This file is protected by copyright (c) 2023-2025 by BlueSky Statistics, LLC.
  * All rights reserved. The copy, modification, or distribution of this file is not
  * allowed without the prior written permission from BlueSky Statistics, LLC.
 */

// Search, sort and type filter for a source variable list (srcVariableList.js). They frame the list as one panel:
//   head (search box, sort menu)  -  the list  -  foot (type filter, count)
// The head and foot are the list's siblings, not its children: drop(), moveToSrc() and dialog recall expect the
// variables to be the list's only rows.
//
// Filtering hides rows with a class. A hidden row is never selected: it is deselected when it gets hidden, and
// selectElement() in handlers.js skips it in a Shift+click range, so a variable that can't be seen can't be moved.
//
// Sorting moves the rows, so Shift+click ranges follow the order on screen. Data order puts them back in the
// order of the list's "order" attribute (the dataset's column order, set by fillContent()).
//
// Events are handled on document because dialogs are inserted as HTML strings.

const {escapeHtml} = global.requireFromRoot("assets/js/utils/htmlSafety");
const {getT} = global.requireFromRoot("localization");
const t = getT('menutoolbar')

const HIDDEN_CLASS = 'src-var-hidden'

// R column class (bs-row-class) -> filter. Any other class is listed under All only.
const TYPE_OF_CLASS = {
    numeric: 'numeric', integer: 'numeric',
    factor: 'factor', ordered: 'factor',
    character: 'character',
    Date: 'date', POSIXct: 'date', POSIXlt: 'date',
    logical: 'logical',
}

// optional: the button appears only when the dataset has such variables
const FILTERS = [
    {type: 'all', label: 'SrcVarAll'},
    {type: 'numeric', label: 'SrcVarNumeric'},
    {type: 'factor', label: 'SrcVarFactor'},
    {type: 'character', label: 'SrcVarString'},
    {type: 'date', label: 'SrcVarDate', optional: true},
    {type: 'logical', label: 'SrcVarLogical', optional: true},
]

const SORTS = [
    {sort: 'data', label: 'SrcVarSortData'},
    {sort: 'az', label: 'SrcVarSortAZ'},
    {sort: 'za', label: 'SrcVarSortZA'},
]

// The sort order chosen last is used by the next dialog too, until the app is restarted
let lastSort = 'data'

const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'})

// Before the list: search and sort
function headHtml(listId) {
    const search = escapeHtml(t('SrcVarSearch'))
    const clear = escapeHtml(t('SrcVarSearchClear'))
    const items = SORTS.map(({sort, label}) =>
        `<button type="button" role="menuitemradio" aria-checked="false" class="src-var-menu-item" data-src-var-sort="${sort}"><span class="src-var-icon src-var-icon-check"></span>${escapeHtml(t(label))}</button>`).join('')
    return `<div class="src-var-head" data-src-var-list="${escapeHtml(listId)}" data-type="all" data-sort="data">
    <div class="src-var-search">
        <span class="src-var-icon src-var-icon-search"></span>
        <input type="text" class="src-var-input" placeholder="${search}" aria-label="${search}" autocomplete="off" spellcheck="false">
        <button type="button" class="src-var-clear" data-src-var-clear="true" title="${clear}" aria-label="${clear}" hidden><span class="src-var-icon src-var-icon-close"></span></button>
    </div>
    <button type="button" class="src-var-sort" data-src-var-sort-menu="true" aria-haspopup="menu" aria-expanded="false"><span class="src-var-icon src-var-icon-sort-data"></span><span class="src-var-icon src-var-icon-caret"></span></button>
    <div class="src-var-menu" role="menu" aria-label="${escapeHtml(t('SrcVarSort'))}" hidden>
        <div class="src-var-menu-title">${escapeHtml(t('SrcVarSort'))}</div>
        ${items}
    </div>
    <div class="src-var-none" hidden>
        <div>${escapeHtml(t('SrcVarNone'))}</div>
        <button type="button" class="src-var-show-all" data-src-var-reset="true">${escapeHtml(t('SrcVarShowAll'))}</button>
    </div>
</div>`
}

// After the list: type filter and count
function footHtml() {
    const buttons = FILTERS.map(({type, label, optional}) => {
        const text = escapeHtml(t(label))
        return `<button type="button" class="src-var-btn" data-src-var-type="${type}" title="${text}" aria-label="${text}" aria-pressed="${type === 'all'}"${optional ? ' hidden' : ''}><span class="src-var-icon src-var-icon-${type}"></span></button>`
    }).join('')
    return `<div class="src-var-foot">
    <div class="src-var-filters" role="group" aria-label="${escapeHtml(t('SrcVarFilter'))}">${buttons}</div>
    <span class="src-var-count" aria-live="polite"></span>
</div>`
}

// The head, list and foot of the panel that el is in
function partsOf(el) {
    const head = el.closest('.src-var-head') || el.closest('.src-var-foot')?.previousElementSibling?.previousElementSibling
    const list = head && head.nextElementSibling
    const foot = list && list.nextElementSibling
    if (!head || !head.classList.contains('src-var-head') || !foot || !foot.classList.contains('src-var-foot')) return null
    return {head, list, foot}
}

const inputOf = head => head.querySelector('.src-var-input')
const rowsOf = list => [...list.children].filter(el => el.classList.contains('list-group-item'))
const typeOf = row => TYPE_OF_CLASS[row.getAttribute('bs-row-class')]

function sorted(list, rows, sort) {
    if (sort === 'data') {
        const order = list.getAttribute('order')
        if (!order) return rows
        const position = new Map(order.split('|||').map((id, i) => [id, i]))
        const at = row => position.has(row.id) ? position.get(row.id) : Infinity
        return rows.map((row, i) => [row, i]).sort((a, b) => (at(a[0]) - at(b[0])) || (a[1] - b[1])).map(a => a[0])
    }
    const by = (a, b) => collator.compare(a.textContent.trim(), b.textContent.trim())
    return rows.slice().sort(sort === 'az' ? by : (a, b) => by(b, a))
}

// Puts the rows in the chosen order and shows those that match the type and the search; updates the controls
function apply(parts) {
    const {head, list, foot} = parts
    const type = head.dataset.type
    const sort = head.dataset.sort
    const query = inputOf(head).value.trim().toLowerCase()
    let rows = rowsOf(list)

    const ordered = sorted(list, rows, sort)
    // Only when it changes: moving rows wakes the list's observer, which calls this again
    if (ordered.some((row, i) => row !== rows[i])) {
        list.append(...ordered)
        rows = ordered
    }

    const counts = {all: rows.length}
    let shown = 0
    rows.forEach(row => {
        const rowType = typeOf(row)
        if (rowType) counts[rowType] = (counts[rowType] || 0) + 1
        const visible = (type === 'all' || rowType === type) && row.textContent.toLowerCase().includes(query)
        row.classList.toggle(HIDDEN_CLASS, !visible)
        if (visible) {
            shown++
            return
        }
        row.classList.remove('active')
        row.removeAttribute('active')
        // The start of a Shift+click range must be a row the user can see
        if (list.getAttribute('clicked') === row.id) {
            list.removeAttribute('clicked')
            list.removeAttribute('shiftclicked')
        }
    })

    FILTERS.forEach(({type: filterType, label, optional}) => {
        const button = foot.querySelector(`[data-src-var-type="${filterType}"]`)
        const count = counts[filterType] || 0
        button.setAttribute('aria-pressed', String(filterType === type))
        button.title = `${t(label)} (${count})`
        // Once shown it stays until the dialog is opened again, also when its last variable is moved out
        if (optional && count > 0) button.hidden = false
    })
    const sortButton = head.querySelector('.src-var-sort')
    const sortName = t(SORTS.find(s => s.sort === sort).label)
    sortButton.classList.toggle('src-var-sorted', sort !== 'data')
    sortButton.firstElementChild.className = `src-var-icon src-var-icon-sort-${sort}`
    sortButton.title = `${t('SrcVarSort')}: ${sortName}`
    sortButton.setAttribute('aria-label', sortButton.title)
    head.querySelectorAll('[data-src-var-sort]').forEach(item => item.setAttribute('aria-checked', String(item.dataset.srcVarSort === sort)))
    head.querySelector('.src-var-clear').hidden = !inputOf(head).value
    head.querySelector('.src-var-none').hidden = !(rows.length > 0 && shown === 0)
    foot.querySelector('.src-var-count').textContent = rows.length ? t('SrcVarShowing', {shown, total: rows.length}) : ''
}

function setMenuOpen(head, open) {
    head.querySelector('.src-var-menu').hidden = !open
    head.querySelector('.src-var-sort').setAttribute('aria-expanded', String(open))
}

function closeMenus(except) {
    document.querySelectorAll('.src-var-head').forEach(head => {
        if (head !== except && !head.querySelector('.src-var-menu').hidden) setMenuOpen(head, false)
    })
}

// Rows come and go in many ways (opening the dialog, history recall, moving, dropping, the SEM dialogs), so
// watch the list instead of calling apply() from each of them. Only added and removed rows are watched.
const watched = new WeakSet()
function watch(parts) {
    if (watched.has(parts.list)) return
    watched.add(parts.list)
    new MutationObserver(() => {
        const current = partsOf(parts.head)
        if (current) apply(current)
    }).observe(parts.list, {childList: true})
}

// Every time a dialog opens it lists all the variables, in the sort order chosen last
function onDialogShow(ev) {
    if (!ev.target.querySelectorAll) return
    ev.target.querySelectorAll('.src-var-head').forEach(head => {
        const parts = partsOf(head)
        if (!parts) return
        FILTERS.filter(f => f.optional).forEach(({type}) => {
            parts.foot.querySelector(`[data-src-var-type="${type}"]`).hidden = true
        })
        head.dataset.type = 'all'
        head.dataset.sort = lastSort
        inputOf(head).value = ''
        setMenuOpen(head, false)
        watch(parts)
        apply(parts)
        parts.list.scrollTop = 0
    })
}

// A click outside an open sort menu closes it. Capture: the list's rows stop their clicks from bubbling.
function onPointerDown(ev) {
    closeMenus(ev.target.closest && ev.target.closest('.src-var-head'))
}

function onClick(ev) {
    const button = ev.target.closest && ev.target.closest('.src-var-head button, .src-var-foot button')
    if (!button) return
    const parts = partsOf(button)
    if (!parts) return
    const {head, list} = parts
    const data = button.dataset
    if (data.srcVarSortMenu) {
        const open = head.querySelector('.src-var-menu').hidden
        setMenuOpen(head, open)
        if (open) head.querySelector('[data-src-var-sort][aria-checked="true"]').focus()
        return
    }
    if (data.srcVarSort) {
        head.dataset.sort = lastSort = data.srcVarSort
        setMenuOpen(head, false)
        head.querySelector('.src-var-sort').focus()
    } else if (data.srcVarType) {
        head.dataset.type = data.srcVarType
    } else if (data.srcVarClear) {
        inputOf(head).value = ''
        inputOf(head).focus()
    } else if (data.srcVarReset) {
        head.dataset.type = 'all'
        inputOf(head).value = ''
    }
    apply(parts)
    list.scrollTop = 0
}

function onInput(ev) {
    if (!ev.target.classList || !ev.target.classList.contains('src-var-input')) return
    const parts = partsOf(ev.target)
    if (!parts) return
    apply(parts)
    parts.list.scrollTop = 0
}

// Capture: runs before the dialog's own Escape handler
function onKeydown(ev) {
    const head = ev.target.closest && ev.target.closest('.src-var-head')
    if (!head) return
    const menu = head.querySelector('.src-var-menu')
    if (!menu.hidden && (ev.key === 'Escape' || ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        ev.preventDefault()
        ev.stopPropagation()
        if (ev.key === 'Escape') {
            setMenuOpen(head, false)
            head.querySelector('.src-var-sort').focus()
            return
        }
        const items = [...menu.querySelectorAll('[data-src-var-sort]')]
        const i = items.indexOf(document.activeElement)
        items[(i + (ev.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus()
        return
    }
    if (!ev.target.classList.contains('src-var-input')) return
    if (ev.key === 'Escape' && ev.target.value) {
        // Clears the search; with an empty box Escape closes the dialog as usual
        ev.preventDefault()
        ev.stopPropagation()
        ev.target.value = ''
        const parts = partsOf(head)
        if (parts) apply(parts)
    } else if (ev.key === 'Enter') {
        ev.preventDefault()
    }
}

// The library can be loaded more than once; the listeners are added once. No document in Node (dialog tools).
if (typeof document !== 'undefined' && !global.__bskySrcVariableFilter) {
    global.__bskySrcVariableFilter = true
    document.addEventListener('show.bs.modal', onDialogShow)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('click', onClick)
    document.addEventListener('input', onInput)
    document.addEventListener('keydown', onKeydown, true)
}

module.exports = {headHtml, footHtml, HIDDEN_CLASS}
