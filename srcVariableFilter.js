/**
  * This file is protected by copyright (c) 2023-2025 by BlueSky Statistics, LLC.
  * All rights reserved. The copy, modification, or distribution of this file is not
  * allowed without the prior written permission from BlueSky Statistics, LLC.
 */

// Type filter and name search at the bottom of a source variable list (srcVariableList.js).
//
// Filtering only hides rows with a class. The rows stay in the list, so the list's order attribute, moving,
// dragging and history recall work as before. A hidden row is never selected: it is deselected when it gets
// hidden, and selectElement() in handlers.js skips it, so the user can't move a variable they can't see.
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

// The controls, placed right after the list and drawn as its bottom edge (custom.css)
function toolsHtml(listId) {
    const id = escapeHtml(listId)
    const buttons = FILTERS.map(({type, label, optional}) => {
        const text = escapeHtml(t(label))
        return `<button type="button" class="src-var-btn" data-src-var-type="${type}" title="${text}" aria-label="${text}" aria-pressed="${type === 'all'}"${optional ? ' hidden' : ''}><span class="src-var-icon src-var-icon-${type}"></span></button>`
    }).join('')
    const search = escapeHtml(t('SrcVarSearch'))
    const close = escapeHtml(t('SrcVarSearchClose'))
    return `<div class="src-var-tools" data-src-var-list="${id}" data-type="all">
    <div class="src-var-none" hidden>
        <div>${escapeHtml(t('SrcVarNone'))}</div>
        <button type="button" class="src-var-show-all" data-src-var-reset="true">${escapeHtml(t('SrcVarShowAll'))}</button>
    </div>
    <div class="src-var-search" hidden>
        <input type="text" class="src-var-input" placeholder="${search}" aria-label="${search}" autocomplete="off" spellcheck="false">
        <button type="button" class="src-var-close" data-src-var-search="close" title="${close}" aria-label="${close}"><span class="src-var-icon src-var-icon-close"></span></button>
    </div>
    <div class="src-var-buttons">
        ${buttons}
        <button type="button" class="src-var-btn" data-src-var-search="toggle" title="${search}" aria-label="${search}" aria-expanded="false"><span class="src-var-icon src-var-icon-search"></span></button>
    </div>
</div>`
}

// The count, e.g. "6 of 16". It sits beside the label but not in it: drop() in handlers.js shows the label's text
function statusHtml(listId) {
    return `<div class="src-var-status" data-src-var-status="${escapeHtml(listId)}" aria-live="polite"></div>`
}

const listOf = tools => document.getElementById(tools.dataset.srcVarList)
const inputOf = tools => tools.querySelector('.src-var-input')
const rowsOf = list => [...list.children].filter(el => el.classList.contains('list-group-item'))
const typeOf = row => TYPE_OF_CLASS[row.getAttribute('bs-row-class')]

// Shows the rows that match the chosen type and the search text, and updates the buttons and the count
function apply(tools) {
    const list = listOf(tools)
    if (!list) return
    const type = tools.dataset.type
    const query = inputOf(tools).value.trim().toLowerCase()
    const rows = rowsOf(list)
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
        const button = tools.querySelector(`[data-src-var-type="${filterType}"]`)
        const count = counts[filterType] || 0
        button.setAttribute('aria-pressed', String(filterType === type))
        button.title = `${t(label)} (${count})`
        // Once shown it stays until the dialog is opened again, also when its last variable is moved out
        if (optional && count > 0) button.hidden = false
    })
    tools.querySelector('.src-var-none').hidden = !(rows.length > 0 && shown === 0)
    const status = [...document.querySelectorAll('[data-src-var-status]')].find(el => el.dataset.srcVarStatus === list.id)
    if (status) status.textContent = rows.length ? t('SrcVarShowing', {shown, total: rows.length}) : ''
}

function setSearchOpen(tools, open) {
    tools.classList.toggle('src-var-searching', open)
    tools.querySelector('.src-var-search').hidden = !open
    tools.querySelector('[data-src-var-search="toggle"]').setAttribute('aria-expanded', String(open))
    // A closed search never filters: closing clears the text
    if (!open) inputOf(tools).value = ''
}

function scrollToTop(tools) {
    const list = listOf(tools)
    if (list) list.scrollTop = 0
}

function closeSearch(tools) {
    setSearchOpen(tools, false)
    apply(tools)
    tools.querySelector('[data-src-var-search="toggle"]').focus()
}

function showAll(tools) {
    tools.dataset.type = 'all'
    setSearchOpen(tools, false)
    apply(tools)
}

// Rows come and go in many ways (opening the dialog, history recall, moving, dropping, the SEM dialogs), so
// watch the list instead of calling apply() from each of them. Only added and removed rows are watched, so
// apply() doesn't trigger itself.
const watched = new WeakSet()
function watch(tools) {
    const list = listOf(tools)
    if (!list || watched.has(list)) return
    watched.add(list)
    new MutationObserver(() => apply(tools)).observe(list, {childList: true})
}

// Every time a dialog opens it lists all the variables
function onDialogShow(ev) {
    if (!ev.target.querySelectorAll) return
    ev.target.querySelectorAll('.src-var-tools').forEach(tools => {
        FILTERS.filter(f => f.optional).forEach(({type}) => {
            tools.querySelector(`[data-src-var-type="${type}"]`).hidden = true
        })
        watch(tools)
        showAll(tools)
    })
}

function onClick(ev) {
    const button = ev.target.closest && ev.target.closest('.src-var-tools button')
    if (!button) return
    const tools = button.closest('.src-var-tools')
    if (button.dataset.srcVarType) {
        tools.dataset.type = button.dataset.srcVarType
        apply(tools)
        scrollToTop(tools)
    } else if (button.dataset.srcVarReset) {
        showAll(tools)
        scrollToTop(tools)
    } else if (button.dataset.srcVarSearch === 'toggle' && !tools.classList.contains('src-var-searching')) {
        setSearchOpen(tools, true)
        inputOf(tools).focus()
    } else {
        closeSearch(tools)
    }
}

function onInput(ev) {
    if (!ev.target.classList || !ev.target.classList.contains('src-var-input')) return
    const tools = ev.target.closest('.src-var-tools')
    apply(tools)
    scrollToTop(tools)
}

function onKeydown(ev) {
    if (!ev.target.classList || !ev.target.classList.contains('src-var-input')) return
    if (ev.key === 'Escape') {
        // Close the search, not the dialog
        ev.preventDefault()
        ev.stopPropagation()
        closeSearch(ev.target.closest('.src-var-tools'))
    } else if (ev.key === 'Enter') {
        ev.preventDefault()
    }
}

// The library can be loaded more than once; the listeners are added once. No document in Node (dialog tools).
if (typeof document !== 'undefined' && !global.__bskySrcVariableFilter) {
    global.__bskySrcVariableFilter = true
    document.addEventListener('show.bs.modal', onDialogShow)
    document.addEventListener('click', onClick)
    document.addEventListener('input', onInput)
    // Capture: runs before the dialog's own Escape handler
    document.addEventListener('keydown', onKeydown, true)
}

module.exports = {toolsHtml, statusHtml, HIDDEN_CLASS}
