package com.kmsautotraders.app.ui.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.kmsautotraders.app.data.*
import kotlinx.coroutines.launch
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OwnerDashboardScreen(
    ownerName: String,
    onLogout: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var selectedTab by remember { mutableIntStateOf(0) }

    var summary by remember { mutableStateOf(DashboardSummary()) }
    var lowStock by remember { mutableStateOf<List<OwnerProduct>>(emptyList()) }
    var orders by remember { mutableStateOf<List<OrderRecord>>(emptyList()) }
    var products by remember { mutableStateOf<List<OwnerProduct>>(emptyList()) }
    var purchases by remember { mutableStateOf<List<PurchaseRecord>>(emptyList()) }
    var sales by remember { mutableStateOf<List<SaleRecord>>(emptyList()) }
    var movements by remember { mutableStateOf<List<StockMovement>>(emptyList()) }
    var users by remember { mutableStateOf<List<AppUser>>(emptyList()) }
    val newOrdersCount = orders.count { it.Status.equals("NEW", ignoreCase = true) }
    val tabs = listOf(
        "Overview",
        if (newOrdersCount > 0) "Orders ($newOrdersCount)" else "Orders",
        "Products",
        "Purchases",
        "Sales",
        "Reports",
        "Users"
    )

    var loading by remember { mutableStateOf(true) }
    var productsLoading by remember { mutableStateOf(false) }
    var dashboardInFlight by remember { mutableStateOf(false) }
    var productsInFlight by remember { mutableStateOf(false) }
    var productsLoaded by remember { mutableStateOf(false) }
    var loadedTabs by remember { mutableStateOf<Set<Int>>(emptySet()) }
    var message by remember { mutableStateOf<String?>(null) }

    fun loadDashboardSummary(force: Boolean = false, bypassCache: Boolean = false) {
        if (dashboardInFlight && !force) return
        scope.launch {
            dashboardInFlight = true
            loading = true
            try {
                val dash = ApiClient.getOwnerDashboard(
                    summaryOnly = false,
                    omitImages = true,
                    bypassCache = bypassCache
                )
                summary = dash.first
                lowStock = dash.second
                orders = runCatching { ApiClient.getOrders() }.getOrElse { orders }
            } catch (e: Exception) {
                message = e.message ?: "Error loading dashboard summary"
            } finally {
                loading = false
                dashboardInFlight = false
            }
        }
    }

    fun loadProductsCatalog(force: Boolean = false, bypassCache: Boolean = false) {
        if (productsInFlight || (productsLoaded && !force)) return
        scope.launch {
            productsInFlight = true
            productsLoading = true
            try {
                products = ApiClient.getOwnerProducts(bypassCache = bypassCache)
                productsLoaded = true
            } catch (e: Exception) {
                message = e.message ?: "Error loading products"
            } finally {
                productsLoading = false
                productsInFlight = false
            }
        }
    }

    fun loadTabData(tabIndex: Int, force: Boolean = false, bypassCache: Boolean = false) {
        if (!force && loadedTabs.contains(tabIndex)) return
        scope.launch {
            loading = true
            try {
                when (tabIndex) {
                    1 -> {
                        orders = runCatching { ApiClient.getOrders() }.getOrElse { orders }
                    }
                    2 -> loadProductsCatalog(force, bypassCache = bypassCache)
                    3 -> {
                        loadProductsCatalog(force, bypassCache = bypassCache)
                        purchases = runCatching { ApiClient.getPurchases() }.getOrElse { purchases }
                    }
                    4 -> {
                        loadProductsCatalog(force, bypassCache = bypassCache)
                        sales = runCatching { ApiClient.getSales() }.getOrElse { sales }
                    }
                    5 -> {
                        movements = runCatching { ApiClient.getStockMovements() }.getOrElse { movements }
                    }
                    6 -> {
                        users = runCatching { ApiClient.getUsers() }.getOrElse { users }
                    }
                }
                loadedTabs = loadedTabs + tabIndex
            } finally {
                loading = false
            }
        }
    }

    fun refreshAll() {
        loadedTabs = emptySet()
        loadDashboardSummary(force = true, bypassCache = true)
        if (selectedTab != 0) {
            loadTabData(selectedTab, force = true, bypassCache = true)
        } else if (productsLoaded) {
            loadProductsCatalog(force = true, bypassCache = true)
        }
    }

    LaunchedEffect(Unit) { loadDashboardSummary() }
    LaunchedEffect(selectedTab) {
        if (selectedTab != 0) {
            loadTabData(selectedTab)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Owner Console", fontWeight = FontWeight.Bold)
                        Text(ownerName, style = MaterialTheme.typography.bodySmall)
                    }
                },
                actions = {
                    IconButton(onClick = { refreshAll() }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh")
                    }
                    IconButton(onClick = onLogout) {
                        Icon(Icons.AutoMirrored.Filled.ExitToApp, contentDescription = "Logout")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            ScrollableTabRow(selectedTabIndex = selectedTab, edgePadding = 12.dp) {
                tabs.forEachIndexed { index, title ->
                    Tab(
                        selected = selectedTab == index,
                        onClick = { selectedTab = index },
                        text = { Text(title, maxLines = 1) }
                    )
                }
            }

            if (loading || productsLoading) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            }
            if (message != null) {
                Text(
                    message!!,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                )
            }

            when (selectedTab) {
                0 -> OverviewTab(
                    summary = summary,
                    lowStock = lowStock,
                    orders = orders,
                    onOpenOrders = { selectedTab = 1 }
                )
                1 -> OrdersTab(
                    orders = orders,
                    onUpdateStatus = { orderId, nextStatus ->
                        scope.launch {
                            try {
                                ApiClient.updateOrderStatus(orderId, nextStatus)
                                orders = orders.map { ord ->
                                    if (ord.Order_ID == orderId || ord.Order_No == orderId) {
                                        ord.copy(Status = nextStatus)
                                    } else {
                                        ord
                                    }
                                }
                                message = "Order marked $nextStatus"
                            } catch (e: Exception) {
                                message = e.message ?: "Unable to update order status"
                            }
                        }
                    }
                )
                2 -> ProductsTab(
                    products = products,
                    onSave = { prod ->
                        scope.launch {
                            try {
                                val saved = ApiClient.saveProduct(prod)
                                products = products.map { existing ->
                                    val sameId = existing.Product_ID.isNotBlank() && existing.Product_ID == saved.Product_ID
                                    val sameSku = existing.Product_ID.isBlank() && existing.SKU.isNotBlank() && existing.SKU.equals(saved.SKU, ignoreCase = true)
                                    if (sameId || sameSku) {
                                        saved
                                    } else {
                                        existing
                                    }
                                }
                                message = "Saved ${saved.Product_Name}"
                                refreshAll()
                            } catch (e: Exception) {
                                message = e.message
                            }
                        }
                    },
                    onPhotoUploaded = { pid, sku, imageUrl ->
                        products = products.map { existing ->
                            val sameId = existing.Product_ID.isNotBlank() && existing.Product_ID == pid
                            val sameSku = existing.Product_ID.isBlank() && sku.isNotBlank() && existing.SKU.equals(sku, ignoreCase = true)
                            if (sameId || sameSku) existing.copy(Image_URL = imageUrl) else existing
                        }
                        message = "Product photo saved permanently to Google Drive"
                        loadProductsCatalog(force = true, bypassCache = true)
                    },
                    onDelete = { id ->
                        scope.launch {
                            try {
                                ApiClient.deleteProduct(id)
                                message = "Product deleted"
                                refreshAll()
                            } catch (e: Exception) {
                                message = e.message
                            }
                        }
                    }
                )
                3 -> PurchasesTab(
                    products = products,
                    purchases = purchases,
                    onRecordPurchase = { pid, qty, price, supplier, inv ->
                        scope.launch {
                            try {
                                ApiClient.recordPurchase(pid, qty, price, supplier, inv)
                                message = "Purchase recorded & stock increased"
                                refreshAll()
                            } catch (e: Exception) {
                                message = e.message
                            }
                        }
                    }
                )
                4 -> SalesTab(
                    products = products,
                    sales = sales,
                    onRecordSale = { buyerType, buyerName, paymentMode, items ->
                        scope.launch {
                            try {
                                ApiClient.recordSale(buyerType, buyerName, paymentMode, items)
                                message = "Sale recorded & stock updated"
                                refreshAll()
                            } catch (e: Exception) {
                                message = e.message
                            }
                        }
                    }
                )
                5 -> ReportsTab(summary, lowStock, movements)
                6 -> UsersTab(
                    users = users,
                    onCreateMechanic = { uname, fname, phone, pass ->
                        scope.launch {
                            try {
                                ApiClient.createMechanic(uname, fname, phone, pass)
                                message = "Mechanic account created"
                                refreshAll()
                            } catch (e: Exception) {
                                message = e.message
                            }
                        }
                    }
                )
            }
        }
    }
}

@Composable
private fun OverviewTab(
    summary: DashboardSummary,
    lowStock: List<OwnerProduct>,
    orders: List<OrderRecord>,
    onOpenOrders: () -> Unit
) {
    val newOrders = orders.filter { it.Status.equals("NEW", ignoreCase = true) }
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                StatCard("Total SKUs", "${summary.totalProducts}", Modifier.weight(1f))
                StatCard("Units in Stock", "${summary.totalUnits}", Modifier.weight(1f))
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                StatCard("Today Sales", "₹${String.format(Locale.US, "%.0f", summary.dailySales)}", Modifier.weight(1f))
                StatCard("New Orders", "${newOrders.size}", Modifier.weight(1f))
            }
        }
        if (newOrders.isNotEmpty()) {
            item {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("New Incoming Orders (${newOrders.size})", fontWeight = FontWeight.Bold)
                            TextButton(onClick = onOpenOrders) {
                                Text("View All")
                            }
                        }
                        newOrders.take(4).forEach { ord ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(Modifier.weight(1f)) {
                                    Text("${ord.Order_No.ifBlank { ord.Order_ID }} · ${ord.Buyer_Name}", fontWeight = FontWeight.SemiBold)
                                    Text("${ord.Buyer_Type} · ${ord.Contact_Phone}", style = MaterialTheme.typography.bodySmall)
                                }
                                Text("₹${formatInr(ord.Total_Amount)}", fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
        item {
            Text("Low Stock Alerts", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
        if (lowStock.isEmpty()) {
            item { Text("All active products are above minimum stock levels.") }
        } else {
            itemsIndexed(lowStock, key = { index, item -> "${item.Product_ID.ifBlank { item.SKU }}_$index" }) { _, item ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(item.Product_Name, fontWeight = FontWeight.Bold)
                            Text("${item.SKU} · Min: ${item.Minimum_Stock}", style = MaterialTheme.typography.bodySmall)
                        }
                        Text(
                            "${item.Current_Stock} left",
                            color = MaterialTheme.colorScheme.error,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun OrdersTab(
    orders: List<OrderRecord>,
    onUpdateStatus: (orderId: String, status: String) -> Unit
) {
    var statusFilter by remember { mutableStateOf("ALL") }
    val filtered = remember(orders, statusFilter) {
        if (statusFilter == "ALL") orders
        else orders.filter { it.Status.equals(statusFilter, ignoreCase = true) }
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                listOf("ALL", "NEW", "CONFIRMED", "COMPLETED").forEach { st ->
                    FilterChip(
                        selected = statusFilter == st,
                        onClick = { statusFilter = st },
                        label = { Text(st) }
                    )
                }
            }
        }
        if (filtered.isEmpty()) {
            item {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "No incoming customer or mechanic orders in this filter.",
                        modifier = Modifier.padding(16.dp),
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            }
        } else {
            itemsIndexed(filtered, key = { index, ord -> "${ord.Order_ID.ifBlank { ord.Order_No }}_$index" }) { _, ord ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(
                                    "${ord.Order_No.ifBlank { ord.Order_ID }} · ${ord.Buyer_Name}",
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    "${ord.Buyer_Type} · ${ord.Contact_Phone.ifBlank { "No phone" }} · ${ord.Status}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                            Text(
                                "₹${formatInr(ord.Total_Amount)}",
                                fontWeight = FontWeight.ExtraBold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                        if (ord.Items.isNotEmpty()) {
                            ord.Items.forEach { it ->
                                Text(
                                    "• ${it.Product_Name} (${it.SKU}) · ${it.Quantity} × ₹${formatInr(it.Unit_Price)}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        } else if (ord.Items_Summary.isNotBlank()) {
                            Text(ord.Items_Summary, style = MaterialTheme.typography.bodySmall)
                        }
                        if (ord.Notes.isNotBlank()) {
                            Text("Note: ${ord.Notes}", style = MaterialTheme.typography.bodySmall)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (ord.Status != "CONFIRMED" && ord.Status != "COMPLETED") {
                                OutlinedButton(onClick = { onUpdateStatus(ord.Order_ID.ifBlank { ord.Order_No }, "CONFIRMED") }) {
                                    Text("Confirm")
                                }
                            }
                            if (ord.Status != "COMPLETED") {
                                Button(onClick = { onUpdateStatus(ord.Order_ID.ifBlank { ord.Order_No }, "COMPLETED") }) {
                                    Text("Complete")
                                }
                            }
                            if (ord.Status != "CANCELLED" && ord.Status != "COMPLETED") {
                                TextButton(onClick = { onUpdateStatus(ord.Order_ID.ifBlank { ord.Order_No }, "CANCELLED") }) {
                                    Text("Cancel")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StatCard(label: String, value: String, modifier: Modifier = Modifier) {
    Card(modifier = modifier) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(modifier = Modifier.height(4.dp))
            Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
        }
    }
}

private fun formatInr(value: Double): String = String.format(Locale.US, "%.2f", value)

private data class PhotoUploadTarget(
    val productId: String,
    val productName: String,
    val sku: String,
    val currentImageUrl: String,
    val updateSheet: Boolean,
    val onSaved: (String) -> Unit
)

@Composable
private fun ProductsTab(
    products: List<OwnerProduct>,
    onSave: (OwnerProduct) -> Unit,
    onPhotoUploaded: (productId: String, sku: String, imageUrl: String) -> Unit,
    onDelete: (String) -> Unit
) {
    var showForm by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var currentPage by remember { mutableIntStateOf(1) }
    val pageSize = 50
    var editingProduct by remember { mutableStateOf<OwnerProduct?>(null) }
    var photoUploadTarget by remember { mutableStateOf<PhotoUploadTarget?>(null) }

    var draftProductId by remember { mutableStateOf("PRD-${System.currentTimeMillis()}") }
    var name by remember { mutableStateOf("") }
    var sku by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Engine") }
    var mrp by remember { mutableStateOf("") }
    var retail by remember { mutableStateOf("") }
    var mechanic by remember { mutableStateOf("") }
    var purchase by remember { mutableStateOf("") }
    var currentStock by remember { mutableStateOf("10") }
    var minStock by remember { mutableStateOf("5") }
    var imageUrl by remember { mutableStateOf("") }

    val filteredProducts = remember(products, searchQuery) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) {
            products
        } else {
            products.filter { p ->
                p.Product_Name.lowercase().contains(q) ||
                    p.SKU.lowercase().contains(q) ||
                    p.Category.lowercase().contains(q) ||
                    p.Product_ID.lowercase().contains(q)
            }
        }
    }

    val totalPages = remember(filteredProducts) {
        maxOf(1, (filteredProducts.size + pageSize - 1) / pageSize)
    }
    val safePage = currentPage.coerceIn(1, totalPages)
    val pagedProducts = remember(filteredProducts, safePage) {
        val start = (safePage - 1) * pageSize
        val end = minOf(start + pageSize, filteredProducts.size)
        if (start >= end) emptyList() else filteredProducts.subList(start, end)
    }

    if (editingProduct != null) {
        OwnerProductEditDialog(
            product = editingProduct!!,
            onDismiss = { editingProduct = null },
            onRequestPhotoUpload = { targetProductId, targetName, targetSku, currentUrl, onApplyUrl ->
                photoUploadTarget = PhotoUploadTarget(
                    productId = targetProductId,
                    productName = targetName,
                    sku = targetSku,
                    currentImageUrl = currentUrl,
                    updateSheet = true,
                    onSaved = { uploadedUrl ->
                        onApplyUrl(uploadedUrl)
                        onPhotoUploaded(targetProductId, targetSku, uploadedUrl)
                    }
                )
            },
            onConfirmSave = { updated ->
                onSave(updated)
                editingProduct = null
            }
        )
    }

    if (photoUploadTarget != null) {
        OwnerPhotoUploadDialog(
            target = photoUploadTarget!!,
            onDismiss = { photoUploadTarget = null },
            onSuccess = { uploadedUrl ->
                photoUploadTarget?.onSaved?.invoke(uploadedUrl)
            }
        )
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = {
                    searchQuery = it
                    currentPage = 1
                },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Search ${products.size} parts by name, SKU, or category") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true
            )
        }
        item {
            Button(
                onClick = {
                    if (!showForm) {
                        draftProductId = "PRD-${System.currentTimeMillis()}"
                    }
                    showForm = !showForm
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(if (showForm) "Close Product Form" else "Add New Spare Part")
            }
        }
        if (showForm) {
            item {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(name, { name = it }, label = { Text("Product Name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(sku, { sku = it }, label = { Text("SKU") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(category, { category = it }, label = { Text("Category") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(
                            mrp,
                            { mrp = it },
                            label = { Text("MRP") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            retail,
                            { retail = it },
                            label = { Text("Retail Price") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            mechanic,
                            { mechanic = it },
                            label = { Text("Mechanic Price") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            purchase,
                            { purchase = it },
                            label = { Text("Purchase Price") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            currentStock,
                            { currentStock = it },
                            label = { Text("Current Stock") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            minStock,
                            { minStock = it },
                            label = { Text("Minimum Stock") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(imageUrl, { imageUrl = it }, label = { Text("Product Image URL (Google Drive)") }, modifier = Modifier.fillMaxWidth())
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            ProductThumbImage(
                                imageUrl = imageUrl,
                                contentDescription = name.ifBlank { "New Product" },
                                size = 52.dp,
                                cornerRadius = 10.dp
                            )
                            OutlinedButton(
                                onClick = {
                                    photoUploadTarget = PhotoUploadTarget(
                                        productId = draftProductId,
                                        productName = name.ifBlank { "New Spare Part" },
                                        sku = sku.ifBlank { "NEW-SKU" },
                                        currentImageUrl = imageUrl,
                                        updateSheet = false,
                                        onSaved = { uploadedUrl -> imageUrl = uploadedUrl }
                                    )
                                },
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.AddAPhoto, contentDescription = null)
                                Spacer(Modifier.width(8.dp))
                                Text(if (imageUrl.isNotBlank()) "Change Photo" else "Upload Photo")
                            }
                        }
                        Button(
                            enabled = name.isNotBlank() && sku.isNotBlank(),
                            onClick = {
                                onSave(
                                    OwnerProduct(
                                        Product_ID = draftProductId,
                                        Product_Name = name.trim(),
                                        SKU = sku.trim(),
                                        Category = category.trim().ifBlank { "General" },
                                        MRP = mrp.toDoubleOrNull() ?: 0.0,
                                        Retail_Price = retail.toDoubleOrNull() ?: 0.0,
                                        Mechanic_Price = mechanic.toDoubleOrNull() ?: 0.0,
                                        Purchase_Price = purchase.toDoubleOrNull() ?: 0.0,
                                        Current_Stock = currentStock.toIntOrNull() ?: 0,
                                        Minimum_Stock = minStock.toIntOrNull() ?: 5,
                                        Image_URL = imageUrl.trim()
                                    )
                                )
                                showForm = false
                                draftProductId = "PRD-${System.currentTimeMillis()}"
                                name = ""; sku = ""; mrp = ""; retail = ""; mechanic = ""; purchase = ""; imageUrl = ""
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Save Product") }
                    }
                }
            }
        }
        itemsIndexed(pagedProducts, key = { index, p -> "${p.Product_ID.ifBlank { p.SKU }}_$index" }) { _, p ->
            Card(
                onClick = { editingProduct = p },
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        ProductThumbImage(
                            imageUrl = p.Image_URL,
                            contentDescription = p.Product_Name,
                            size = 52.dp,
                            cornerRadius = 10.dp
                        )
                        Column(Modifier.weight(1f)) {
                            Text(p.Product_Name, fontWeight = FontWeight.Bold)
                            Text(
                                "${p.SKU} · ${p.Category} · Stock: ${p.Current_Stock} (Min ${p.Minimum_Stock})",
                                style = MaterialTheme.typography.bodySmall
                            )
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "Purchase: ₹${formatInr(p.purchasePrice)} · Mechanic: ₹${formatInr(p.mechanicPrice)}",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                "Retail: ₹${formatInr(p.retailPrice)} · MRP: ₹${formatInr(p.mrp)}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        IconButton(onClick = { editingProduct = p }) {
                            Icon(Icons.Default.Edit, contentDescription = "Edit Product", tint = MaterialTheme.colorScheme.primary)
                        }
                        IconButton(onClick = { onDelete(p.Product_ID) }) {
                            Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.error)
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        OutlinedButton(
                            onClick = {
                                photoUploadTarget = PhotoUploadTarget(
                                    productId = p.Product_ID,
                                    productName = p.Product_Name,
                                    sku = p.SKU,
                                    currentImageUrl = p.Image_URL,
                                    updateSheet = true,
                                    onSaved = { uploadedUrl ->
                                        onPhotoUploaded(p.Product_ID, p.SKU, uploadedUrl)
                                    }
                                )
                            },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Icon(
                                Icons.Default.AddAPhoto,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                if (p.Image_URL.isNotBlank()) "Change Photo" else "Upload Photo",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }
            }
        }
        if (filteredProducts.isNotEmpty()) {
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedButton(
                        onClick = { currentPage = maxOf(1, safePage - 1) },
                        enabled = safePage > 1
                    ) { Text("Prev") }
                    Text(
                        "Page $safePage / $totalPages (${filteredProducts.size} parts)",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    OutlinedButton(
                        onClick = { currentPage = minOf(totalPages, safePage + 1) },
                        enabled = safePage < totalPages
                    ) { Text("Next") }
                }
            }
        }
    }
}

@Composable
private fun OwnerProductEditDialog(
    product: OwnerProduct,
    onDismiss: () -> Unit,
    onRequestPhotoUpload: (
        productId: String,
        productName: String,
        sku: String,
        currentImageUrl: String,
        onApplied: (String) -> Unit
    ) -> Unit,
    onConfirmSave: (OwnerProduct) -> Unit
) {
    val prodKey = Triple(product.Product_ID, product.SKU, product.Purchase_Price)
    val priceKey = Triple(product.Mechanic_Price, product.Retail_Price, product.MRP)
    var name by remember(prodKey) { mutableStateOf(product.Product_Name) }
    var sku by remember(prodKey) { mutableStateOf(product.SKU) }
    var category by remember(prodKey) { mutableStateOf(product.Category) }
    var purchasePriceText by remember(prodKey, priceKey) { mutableStateOf(if (product.Purchase_Price > 0) formatInr(product.Purchase_Price) else "") }
    var mechanicPriceText by remember(prodKey, priceKey) { mutableStateOf(if (product.Mechanic_Price > 0) formatInr(product.Mechanic_Price) else "") }
    var retailPriceText by remember(prodKey, priceKey) { mutableStateOf(if (product.Retail_Price > 0) formatInr(product.Retail_Price) else "") }
    var mrpText by remember(prodKey, priceKey) { mutableStateOf(if (product.MRP > 0) formatInr(product.MRP) else "") }
    var currentStockText by remember(prodKey, product.Current_Stock) { mutableStateOf(product.Current_Stock.toString()) }
    var minStockText by remember(prodKey, product.Minimum_Stock) { mutableStateOf(product.Minimum_Stock.toString()) }
    var imageUrl by remember(prodKey, product.Image_URL) { mutableStateOf(product.Image_URL) }
    var validationError by remember(prodKey, priceKey) { mutableStateOf<String?>(null) }

    fun validatePositiveOrKeep(raw: String, existing: Double, fieldName: String): Double? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) {
            if (existing > 0.0) {
                validationError = "$fieldName cannot be blank when an existing price (₹${formatInr(existing)}) is set."
                return null
            }
            return 0.0
        }
        val parsed = trimmed.toDoubleOrNull()
        if (parsed == null || !parsed.isFinite() || parsed < 0.0) {
            validationError = "Enter a valid number for $fieldName."
            return null
        }
        if (parsed == 0.0 && existing > 0.0) {
            validationError = "$fieldName cannot overwrite existing price ₹${formatInr(existing)} with 0."
            return null
        }
        return parsed
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text("Edit Product & Prices", fontWeight = FontWeight.Bold)
                Text(
                    "ID: ${product.Product_ID}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Product Name") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = sku,
                    onValueChange = { sku = it },
                    label = { Text("SKU") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = category,
                    onValueChange = { category = it },
                    label = { Text("Category") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = purchasePriceText,
                    onValueChange = { purchasePriceText = it; validationError = null },
                    label = { Text("Purchase Price (₹)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = mechanicPriceText,
                    onValueChange = { mechanicPriceText = it; validationError = null },
                    label = { Text("Mechanic Price (₹)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = retailPriceText,
                    onValueChange = { retailPriceText = it; validationError = null },
                    label = { Text("Retail Price (₹)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = mrpText,
                    onValueChange = { mrpText = it; validationError = null },
                    label = { Text("MRP (₹)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = currentStockText,
                    onValueChange = { currentStockText = it },
                    label = { Text("Current Stock") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    value = minStockText,
                    onValueChange = { minStockText = it },
                    label = { Text("Minimum Stock") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    ProductThumbImage(
                        imageUrl = imageUrl,
                        contentDescription = name.ifBlank { product.Product_Name },
                        size = 54.dp,
                        cornerRadius = 10.dp
                    )
                    OutlinedButton(
                        onClick = {
                            onRequestPhotoUpload(
                                product.Product_ID,
                                name.ifBlank { product.Product_Name },
                                sku.ifBlank { product.SKU },
                                imageUrl
                            ) { uploadedUrl ->
                                imageUrl = uploadedUrl
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.AddAPhoto, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        Text(if (imageUrl.isNotBlank()) "Change Photo" else "Upload Photo")
                    }
                }
                OutlinedTextField(
                    value = imageUrl,
                    onValueChange = { imageUrl = it },
                    label = { Text("Image URL") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                if (validationError != null) {
                    Text(
                        text = validationError!!,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val cleanName = name.trim()
                    val cleanSku = sku.trim()
                    if (cleanName.isEmpty() || cleanSku.isEmpty()) {
                        validationError = "Product Name and SKU are required."
                        return@Button
                    }
                    val nextPurchase = validatePositiveOrKeep(purchasePriceText, product.Purchase_Price, "Purchase Price") ?: return@Button
                    val nextMechanic = validatePositiveOrKeep(mechanicPriceText, product.Mechanic_Price, "Mechanic Price") ?: return@Button
                    val nextRetail = validatePositiveOrKeep(retailPriceText, product.Retail_Price, "Retail Price") ?: return@Button
                    val nextMrp = validatePositiveOrKeep(mrpText, product.MRP, "MRP") ?: return@Button

                    onConfirmSave(
                        product.copy(
                            Product_Name = cleanName,
                            SKU = cleanSku,
                            Category = category.trim().ifBlank { product.Category.ifBlank { "General" } },
                            Purchase_Price = nextPurchase,
                            Mechanic_Price = nextMechanic,
                            Retail_Price = nextRetail,
                            MRP = nextMrp,
                            Current_Stock = currentStockText.trim().toIntOrNull()?.coerceAtLeast(0) ?: product.Current_Stock,
                            Minimum_Stock = minStockText.trim().toIntOrNull()?.coerceAtLeast(0) ?: product.Minimum_Stock,
                            Image_URL = imageUrl.trim()
                        )
                    )
                }
            ) {
                Text("Save Prices")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        }
    )
}

@Composable
private fun OwnerPhotoUploadDialog(
    target: PhotoUploadTarget,
    onDismiss: () -> Unit,
    onSuccess: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var prepared by remember(target.productId) { mutableStateOf<PreparedProductImage?>(null) }
    var stage by remember(target.productId) { mutableStateOf("idle") } // idle, compressing, uploading, success, error
    var statusText by remember(target.productId) { mutableStateOf<String?>(null) }
    var errorText by remember(target.productId) { mutableStateOf<String?>(null) }
    var pendingCameraUri by remember(target.productId) { mutableStateOf<Uri?>(null) }

    DisposableEffect(target.productId) {
        onDispose {
            prepared?.previewBitmap?.recycle()
        }
    }

    fun processSelectedUri(uri: Uri) {
        scope.launch {
            stage = "compressing"
            errorText = null
            statusText = "Optimizing photo for permanent Google Drive upload..."
            try {
                val next = ProductImageHelper.prepareCompressedImage(
                    context = context,
                    uri = uri,
                    productId = target.productId
                )
                prepared?.previewBitmap?.recycle()
                prepared = next
                stage = "idle"
                statusText = null
            } catch (e: Exception) {
                stage = "error"
                errorText = e.message ?: "Could not prepare selected image."
                statusText = null
            }
        }
    }

    val galleryLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.GetContent()
    ) { uri ->
        if (uri != null) {
            processSelectedUri(uri)
        }
    }

    val cameraLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.TakePicture()
    ) { captured ->
        val uri = pendingCameraUri
        if (captured && uri != null) {
            processSelectedUri(uri)
        }
    }

    val isBusy = stage == "compressing" || stage == "uploading"

    AlertDialog(
        onDismissRequest = { if (!isBusy) onDismiss() },
        title = {
            Column {
                Text(
                    if (target.currentImageUrl.isNotBlank()) "Change Product Photo" else "Upload Product Photo",
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "${target.productName} · ${target.sku}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    "Drive: KMS_PRODUCT_IMAGES/${prepared?.fileName ?: "${ProductImageHelper.sanitizeProductIdBase(target.productId)}.jpg"}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        enabled = !isBusy,
                        onClick = {
                            runCatching {
                                val tempUri = ProductImageHelper.createCameraTempUri(context)
                                pendingCameraUri = tempUri
                                cameraLauncher.launch(tempUri)
                            }.onFailure { err ->
                                errorText = err.message ?: "Camera unavailable on this device."
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.PhotoCamera, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Camera")
                    }
                    OutlinedButton(
                        enabled = !isBusy,
                        onClick = { galleryLauncher.launch("image/*") },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Default.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Gallery")
                    }
                }

                Text(
                    "Supported formats: JPG, JPEG, PNG, WEBP",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                if (target.currentImageUrl.isNotBlank()) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            "Current Product Photo",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold
                        )
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(110.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(Color.White),
                            contentAlignment = Alignment.Center
                        ) {
                            ProductThumbImage(
                                imageUrl = target.currentImageUrl,
                                contentDescription = target.productName,
                                size = 104.dp,
                                cornerRadius = 8.dp,
                                contentScale = ContentScale.Fit
                            )
                        }
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            "Preview Before Saving",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.primary
                        )
                        if (prepared != null) {
                            Text(
                                "${prepared!!.width}×${prepared!!.height} · ${maxOf(1, prepared!!.compressedBytes / 1024)} KB",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(180.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.surfaceVariant),
                        contentAlignment = Alignment.Center
                    ) {
                        val currentPrepared = prepared
                        if (stage == "compressing") {
                            CircularProgressIndicator()
                        } else if (currentPrepared != null && !currentPrepared.previewBitmap.isRecycled) {
                            Image(
                                bitmap = currentPrepared.previewBitmap.asImageBitmap(),
                                contentDescription = "Preview for ${target.productName}",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier.fillMaxSize().padding(6.dp)
                            )
                        } else {
                            Text(
                                "Take a camera photo or pick from gallery to preview before saving.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(16.dp)
                            )
                        }
                    }
                }

                if (stage == "compressing" || stage == "uploading") {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }

                if (statusText != null) {
                    Text(
                        statusText!!,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (stage == "success") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        fontWeight = if (stage == "success") FontWeight.SemiBold else FontWeight.Normal
                    )
                }

                if (errorText != null) {
                    Text(
                        errorText!!,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }
        },
        confirmButton = {
            if (stage == "success") {
                Button(onClick = onDismiss) {
                    Text("Done")
                }
            } else {
                Button(
                    enabled = prepared != null && !isBusy,
                    onClick = {
                        val ready = prepared ?: return@Button
                        scope.launch {
                            stage = "uploading"
                            errorText = null
                            statusText = "Uploading permanently to Google Drive (KMS_PRODUCT_IMAGES)..."
                            try {
                                val res = ApiClient.uploadProductImage(
                                    productId = target.productId,
                                    sku = target.sku,
                                    fileName = ready.fileName,
                                    mimeType = ready.mimeType,
                                    imageBase64 = ready.base64,
                                    updateSheet = target.updateSheet
                                )
                                stage = "success"
                                statusText = if (res.sheetUpdated) {
                                    "Photo saved to Google Drive (${res.fileName}) and PRODUCTS sheet updated."
                                } else {
                                    "Photo saved to Google Drive (${res.fileName}). Click Save Product to attach."
                                }
                                onSuccess(res.imageUrl)
                            } catch (e: Exception) {
                                stage = "error"
                                statusText = null
                                errorText = e.message ?: "Photo upload failed. Please retry."
                            }
                        }
                    }
                ) {
                    Text(if (stage == "uploading") "Uploading..." else "Save & Upload Photo")
                }
            }
        },
        dismissButton = {
            TextButton(
                enabled = !isBusy,
                onClick = onDismiss
            ) {
                Text(if (stage == "success") "Close" else "Cancel")
            }
        }
    )
}

@Composable
private fun PurchasesTab(
    products: List<OwnerProduct>,
    purchases: List<PurchaseRecord>,
    onRecordPurchase: (String, Int, Double, String, String) -> Unit
) {
    var selectedProduct by remember(products) { mutableStateOf(products.firstOrNull()) }
    var qty by remember { mutableStateOf("10") }
    var price by remember { mutableStateOf("") }
    var supplier by remember { mutableStateOf("") }
    var invoice by remember { mutableStateOf("") }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Record Stock Purchase (+Stock)", fontWeight = FontWeight.Bold)
                    Text("Selected: ${selectedProduct?.Product_Name ?: "None"}")
                    OutlinedTextField(supplier, { supplier = it }, label = { Text("Supplier Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(invoice, { invoice = it }, label = { Text("Supplier Invoice No") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(qty, { qty = it }, label = { Text("Quantity") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(price, { price = it }, label = { Text("Purchase Price / Unit") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        enabled = selectedProduct != null && (qty.toIntOrNull() ?: 0) > 0,
                        onClick = {
                            selectedProduct?.let { prod ->
                                onRecordPurchase(
                                    prod.Product_ID,
                                    qty.toIntOrNull() ?: 0,
                                    price.toDoubleOrNull() ?: prod.Purchase_Price,
                                    supplier.ifBlank { "General Supplier" },
                                    invoice.ifBlank { "INV-${System.currentTimeMillis()}" }
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Record Purchase & Increase Stock") }
                }
            }
        }
        itemsIndexed(purchases, key = { index, pur -> "${pur.Purchase_ID}_$index" }) { _, pur ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column {
                        Text(pur.Product_Name, fontWeight = FontWeight.Bold)
                        Text("${pur.Supplier_Name} · ${pur.Invoice_No}", style = MaterialTheme.typography.bodySmall)
                    }
                    Text("+${pur.Quantity} · ₹${pur.Total_Amount}", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun SalesTab(
    products: List<OwnerProduct>,
    sales: List<SaleRecord>,
    onRecordSale: (String, String, String, List<SaleLineInput>) -> Unit
) {
    var selectedProduct by remember(products) { mutableStateOf(products.firstOrNull()) }
    var buyerType by remember { mutableStateOf("CUSTOMER") }
    var buyerName by remember { mutableStateOf("") }
    var qty by remember { mutableStateOf("1") }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Record Sale (-Stock)", fontWeight = FontWeight.Bold)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = buyerType == "CUSTOMER", onClick = { buyerType = "CUSTOMER" }, label = { Text("Customer") })
                        FilterChip(selected = buyerType == "MECHANIC", onClick = { buyerType = "MECHANIC" }, label = { Text("Mechanic") })
                    }
                    Text("Item: ${selectedProduct?.Product_Name ?: "None"} (Stock: ${selectedProduct?.Current_Stock ?: 0})")
                    OutlinedTextField(buyerName, { buyerName = it }, label = { Text("Buyer Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(qty, { qty = it }, label = { Text("Quantity") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        enabled = selectedProduct != null && (qty.toIntOrNull() ?: 0) > 0,
                        onClick = {
                            selectedProduct?.let { prod ->
                                onRecordSale(
                                    buyerType,
                                    buyerName.ifBlank { buyerType },
                                    "CASH",
                                    listOf(SaleLineInput(prod.Product_ID, qty.toIntOrNull() ?: 1))
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Complete Sale") }
                }
            }
        }
        itemsIndexed(sales, key = { index, sale -> "${sale.Sale_ID}_$index" }) { _, sale ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column {
                        Text("${sale.Invoice_No} · ${sale.Buyer_Name}", fontWeight = FontWeight.Bold)
                        Text("${sale.Buyer_Type} · ${sale.Payment_Mode}", style = MaterialTheme.typography.bodySmall)
                    }
                    Text("₹${sale.Total_Amount}", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}

@Composable
private fun ReportsTab(
    summary: DashboardSummary,
    lowStock: List<OwnerProduct>,
    movements: List<StockMovement>
) {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Sales Summary", fontWeight = FontWeight.Bold)
                    Text("Daily Sales: ₹${String.format(Locale.US, "%.2f", summary.dailySales)}")
                    Text("Monthly Sales: ₹${String.format(Locale.US, "%.2f", summary.monthlySales)}")
                    Text("Yearly Sales: ₹${String.format(Locale.US, "%.2f", summary.yearlySales)}")
                    Spacer(Modifier.height(6.dp))
                    Text("Stock Valuation (Purchase Cost): ₹${String.format(Locale.US, "%.2f", summary.stockCostValue)}")
                    Text("Stock Valuation (Retail): ₹${String.format(Locale.US, "%.2f", summary.stockRetailValue)}")
                    Text("Low Stock Items: ${lowStock.size}")
                }
            }
        }
        item { Text("Recent Stock Movements", fontWeight = FontWeight.Bold) }
        itemsIndexed(movements.take(25), key = { index, m -> "${m.Movement_ID}_$index" }) { _, m ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(Modifier.weight(1f)) {
                        Text("${m.Product_Name} (${m.Movement_Type})", fontWeight = FontWeight.SemiBold)
                        Text("${m.Stock_Before} -> ${m.Stock_After} · ${m.Notes}", style = MaterialTheme.typography.bodySmall)
                    }
                    Text(
                        if (m.Qty_Change >= 0) "+${m.Qty_Change}" else "${m.Qty_Change}",
                        fontWeight = FontWeight.Bold,
                        color = if (m.Qty_Change >= 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                    )
                }
            }
        }
    }
}

@Composable
private fun UsersTab(
    users: List<AppUser>,
    onCreateMechanic: (String, String, String, String) -> Unit
) {
    var username by remember { mutableStateOf("") }
    var fullName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Create Mechanic Login", fontWeight = FontWeight.Bold)
                    OutlinedTextField(username, { username = it }, label = { Text("Username") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(fullName, { fullName = it }, label = { Text("Mechanic Name") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(phone, { phone = it }, label = { Text("Phone") }, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(password, { password = it }, label = { Text("Password (min 4 chars)") }, modifier = Modifier.fillMaxWidth())
                    Button(
                        enabled = username.isNotBlank() && fullName.isNotBlank() && password.length >= 4,
                        onClick = {
                            onCreateMechanic(username, fullName, phone, password)
                            username = ""; fullName = ""; phone = ""; password = ""
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Create Mechanic Account") }
                }
            }
        }
        itemsIndexed(users, key = { index, u -> "${u.User_ID}_$index" }) { _, u ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column {
                        Text(u.Full_Name, fontWeight = FontWeight.Bold)
                        Text("@${u.Username} · ${u.Phone}", style = MaterialTheme.typography.bodySmall)
                    }
                    Text(u.Role, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }
}
