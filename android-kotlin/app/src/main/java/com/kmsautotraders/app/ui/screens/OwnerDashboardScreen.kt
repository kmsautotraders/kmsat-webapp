package com.kmsautotraders.app.ui.screens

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
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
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
    val tabs = listOf("Overview", "Products", "Purchases", "Sales", "Reports", "Users")

    var summary by remember { mutableStateOf(DashboardSummary()) }
    var lowStock by remember { mutableStateOf<List<OwnerProduct>>(emptyList()) }
    var products by remember { mutableStateOf<List<OwnerProduct>>(emptyList()) }
    var purchases by remember { mutableStateOf<List<PurchaseRecord>>(emptyList()) }
    var sales by remember { mutableStateOf<List<SaleRecord>>(emptyList()) }
    var movements by remember { mutableStateOf<List<StockMovement>>(emptyList()) }
    var users by remember { mutableStateOf<List<AppUser>>(emptyList()) }

    var loading by remember { mutableStateOf(true) }
    var message by remember { mutableStateOf<String?>(null) }

    fun refreshAll() {
        scope.launch {
            loading = true
            try {
                products = ApiClient.getOwnerProducts()
                try {
                    val dash = ApiClient.getOwnerDashboard()
                    summary = dash.first
                    lowStock = dash.second
                } catch (_: Exception) {
                    // Keep products loaded even if summary call fails
                }
                purchases = runCatching { ApiClient.getPurchases() }.getOrElse { purchases }
                sales = runCatching { ApiClient.getSales() }.getOrElse { sales }
                movements = runCatching { ApiClient.getStockMovements() }.getOrElse { movements }
                users = runCatching { ApiClient.getUsers() }.getOrElse { users }
            } catch (e: Exception) {
                message = e.message ?: "Error loading data"
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) { refreshAll() }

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

            if (loading) {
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
                0 -> OverviewTab(summary, lowStock)
                1 -> ProductsTab(
                    products = products,
                    onSave = { prod ->
                        scope.launch {
                            try {
                                val saved = ApiClient.saveProduct(prod)
                                products = products.map { existing ->
                                    if (existing.Product_ID.isNotBlank() && existing.Product_ID == saved.Product_ID) {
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
                2 -> PurchasesTab(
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
                3 -> SalesTab(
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
                4 -> ReportsTab(summary, lowStock, movements)
                5 -> UsersTab(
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
private fun OverviewTab(summary: DashboardSummary, lowStock: List<OwnerProduct>) {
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
                StatCard("Low Stock", "${summary.lowStockCount}", Modifier.weight(1f))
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

@Composable
private fun ProductsTab(
    products: List<OwnerProduct>,
    onSave: (OwnerProduct) -> Unit,
    onDelete: (String) -> Unit
) {
    var showForm by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var editingProduct by remember { mutableStateOf<OwnerProduct?>(null) }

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

    if (editingProduct != null) {
        OwnerProductEditDialog(
            product = editingProduct!!,
            onDismiss = { editingProduct = null },
            onConfirmSave = { updated ->
                onSave(updated)
                editingProduct = null
            }
        )
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Search ${products.size} parts by name, SKU, or category") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                singleLine = true
            )
        }
        item {
            Button(onClick = { showForm = !showForm }, modifier = Modifier.fillMaxWidth()) {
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
                        OutlinedTextField(imageUrl, { imageUrl = it }, label = { Text("Product Image URL (optional)") }, modifier = Modifier.fillMaxWidth())
                        Button(
                            enabled = name.isNotBlank() && sku.isNotBlank(),
                            onClick = {
                                onSave(
                                    OwnerProduct(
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
                                name = ""; sku = ""; mrp = ""; retail = ""; mechanic = ""; purchase = ""; imageUrl = ""
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Save Product") }
                    }
                }
            }
        }
        itemsIndexed(filteredProducts, key = { index, p -> "${p.Product_ID.ifBlank { p.SKU }}_$index" }) { _, p ->
            Card(
                onClick = { editingProduct = p },
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    if (p.Image_URL.isNotBlank()) {
                        AsyncImage(
                            model = p.Image_URL,
                            contentDescription = p.Product_Name,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(48.dp)
                                .clip(RoundedCornerShape(10.dp))
                        )
                    }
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
            }
        }
    }
}

@Composable
private fun OwnerProductEditDialog(
    product: OwnerProduct,
    onDismiss: () -> Unit,
    onConfirmSave: (OwnerProduct) -> Unit
) {
    var name by remember(product) { mutableStateOf(product.Product_Name) }
    var sku by remember(product) { mutableStateOf(product.SKU) }
    var category by remember(product) { mutableStateOf(product.Category) }
    var purchasePriceText by remember(product) { mutableStateOf(if (product.Purchase_Price > 0) formatInr(product.Purchase_Price) else "") }
    var mechanicPriceText by remember(product) { mutableStateOf(if (product.Mechanic_Price > 0) formatInr(product.Mechanic_Price) else "") }
    var retailPriceText by remember(product) { mutableStateOf(if (product.Retail_Price > 0) formatInr(product.Retail_Price) else "") }
    var mrpText by remember(product) { mutableStateOf(if (product.MRP > 0) formatInr(product.MRP) else "") }
    var currentStockText by remember(product) { mutableStateOf(product.Current_Stock.toString()) }
    var minStockText by remember(product) { mutableStateOf(product.Minimum_Stock.toString()) }
    var imageUrl by remember(product) { mutableStateOf(product.Image_URL) }
    var validationError by remember(product) { mutableStateOf<String?>(null) }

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
