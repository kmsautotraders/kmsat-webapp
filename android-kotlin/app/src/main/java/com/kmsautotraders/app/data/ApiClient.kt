package com.kmsautotraders.app.data

import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.google.gson.JsonDeserializer
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.reflect.TypeToken
import com.kmsautotraders.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

object ApiClient {
    private val lenientDoubleDeserializer = JsonDeserializer { json, _, _ ->
        if (json == null || json.isJsonNull) {
            0.0
        } else if (json.isJsonPrimitive) {
            val prim = json.asJsonPrimitive
            when {
                prim.isNumber -> prim.asDouble.let { if (it.isFinite()) it else 0.0 }
                prim.isString -> {
                    val cleaned = prim.asString
                        .replace("₹", "")
                        .replace("INR", "", ignoreCase = true)
                        .replace("Rs.", "", ignoreCase = true)
                        .replace(",", "")
                        .trim()
                    cleaned.toDoubleOrNull()?.let { if (it.isFinite()) it else 0.0 } ?: 0.0
                }
                else -> 0.0
            }
        } else {
            0.0
        }
    }

    private val lenientIntDeserializer = JsonDeserializer { json, _, _ ->
        if (json == null || json.isJsonNull) {
            0
        } else if (json.isJsonPrimitive) {
            val prim = json.asJsonPrimitive
            when {
                prim.isNumber -> prim.asDouble.toInt()
                prim.isString -> {
                    val cleaned = prim.asString
                        .replace(",", "")
                        .trim()
                    cleaned.toDoubleOrNull()?.toInt() ?: 0
                }
                else -> 0
            }
        } else {
            0
        }
    }

    private fun parseJsonDouble(el: JsonElement?): Double? {
        if (el == null || el.isJsonNull || !el.isJsonPrimitive) return null
        val prim = el.asJsonPrimitive
        return when {
            prim.isNumber -> prim.asDouble.takeIf { it.isFinite() }
            prim.isString -> {
                val cleaned = prim.asString
                    .replace("₹", "")
                    .replace("INR", "", ignoreCase = true)
                    .replace("Rs.", "", ignoreCase = true)
                    .replace(",", "")
                    .trim()
                if (cleaned.isEmpty()) null else cleaned.toDoubleOrNull()?.takeIf { it.isFinite() }
            }
            else -> null
        }
    }

    private fun extractString(obj: JsonObject, keys: List<String>, fallback: String = ""): String {
        for (key in keys) {
            val el = obj.get(key)
            if (el != null && !el.isJsonNull && el.isJsonPrimitive) {
                val str = el.asString.trim()
                if (str.isNotEmpty()) return str
            }
        }
        return fallback
    }

    private val driveFileIdRegex = Regex("""/file/d/([a-zA-Z0-9_-]+)""")
    private val driveQueryIdRegex = Regex("""[?&]id=([a-zA-Z0-9_-]+)""")
    private val lh3FileIdRegex = Regex("""^https?://lh3\.googleusercontent\.com/d/([a-zA-Z0-9_-]+)""", RegexOption.IGNORE_CASE)

    fun normalizeProductImageUrl(raw: String): String {
        val u = raw.trim()
        if (u.isEmpty()) return ""
        if (u.startsWith("https://drive.google.com/", ignoreCase = true) ||
            u.startsWith("http://drive.google.com/", ignoreCase = true)
        ) {
            val fileId = driveFileIdRegex.find(u)?.groupValues?.getOrNull(1)
                ?: driveQueryIdRegex.find(u)?.takeIf { !u.contains("/thumbnail", ignoreCase = true) }?.groupValues?.getOrNull(1)
            if (!fileId.isNullOrBlank()) {
                return "https://drive.google.com/thumbnail?id=$fileId&sz=w800"
            }
        }
        if (u.startsWith("https://", ignoreCase = true) || u.startsWith("http://", ignoreCase = true)) {
            return u
        }
        if (u.startsWith("/")) {
            val base = BuildConfig.WEB_APP_BASE_URL.trim().trimEnd('/')
            return if (base.startsWith("https://", ignoreCase = true) || base.startsWith("http://", ignoreCase = true)) {
                "$base$u"
            } else {
                ""
            }
        }
        return ""
    }

    fun getProductImageCandidates(raw: String): List<String> {
        val u = raw.trim()
        if (u.isEmpty()) return emptyList()
        if (u.startsWith("https://drive.google.com/", ignoreCase = true) ||
            u.startsWith("http://drive.google.com/", ignoreCase = true)
        ) {
            val fileId = driveFileIdRegex.find(u)?.groupValues?.getOrNull(1)
                ?: driveQueryIdRegex.find(u)?.groupValues?.getOrNull(1)
            if (!fileId.isNullOrBlank()) {
                return listOf(
                    "https://drive.google.com/thumbnail?id=$fileId&sz=w800",
                    "https://lh3.googleusercontent.com/d/$fileId=w800",
                    "https://drive.google.com/uc?export=view&id=$fileId"
                ).distinct()
            }
        }
        val lh3Id = lh3FileIdRegex.find(u)?.groupValues?.getOrNull(1)
        if (!lh3Id.isNullOrBlank()) {
            return listOf(
                u,
                "https://drive.google.com/thumbnail?id=$lh3Id&sz=w800",
                "https://drive.google.com/uc?export=view&id=$lh3Id"
            ).distinct()
        }
        val normalized = normalizeProductImageUrl(u)
        return if (normalized.isNotBlank()) listOf(normalized) else emptyList()
    }

    private fun extractPrice(obj: JsonObject, keys: List<String>, fallback: Double = 0.0): Double {
        var zeroSeen = false
        for (key in keys) {
            if (!obj.has(key)) continue
            val parsed = parseJsonDouble(obj.get(key)) ?: continue
            if (parsed > 0.0) return parsed
            if (parsed == 0.0) zeroSeen = true
        }
        return if (zeroSeen) 0.0 else fallback
    }

    private fun extractStock(obj: JsonObject, keys: List<String>, fallback: Int = 0): Int {
        var found: Int? = null
        for (key in keys) {
            if (!obj.has(key)) continue
            val parsed = parseJsonDouble(obj.get(key)) ?: continue
            val intVal = parsed.toInt().coerceAtLeast(0)
            if (intVal > 0) return intVal
            if (found == null) found = intVal
        }
        return found ?: fallback
    }

    private val ownerProductDeserializer = JsonDeserializer { json, _, _ ->
        val obj = json?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
        val pid = extractString(obj, listOf("Product_ID", "productId", "product_id", "Product ID"))
        val sku = extractString(obj, listOf("SKU", "sku", "Sku"))
        val name = extractString(obj, listOf("Product_Name", "productName", "product_name", "Product Name"), pid.ifBlank { sku })
        OwnerProduct(
            Product_ID = pid,
            Product_Name = name,
            SKU = sku,
            Category = extractString(obj, listOf("Category", "category"), "General"),
            Brand = extractString(obj, listOf("Brand", "brand")),
            MRP = extractPrice(obj, listOf("MRP", "mrp", "Max_Retail_Price", "max_retail_price", "Max Retail Price")),
            Retail_Price = extractPrice(obj, listOf("Retail_Price", "retailPrice", "retail_price", "Retail Price")),
            Mechanic_Price = extractPrice(obj, listOf("Mechanic_Price", "mechanicPrice", "mechanic_price", "Mechanic Price", "workshop_price", "workshopPrice")),
            Purchase_Price = extractPrice(obj, listOf("Purchase_Price", "purchasePrice", "purchase_price", "Purchase Price", "cost_price", "costPrice")),
            Current_Stock = extractStock(obj, listOf("Current_Stock", "currentStock", "current_stock", "Current Stock")),
            Minimum_Stock = extractStock(obj, listOf("Minimum_Stock", "minimumStock", "minimum_stock", "Minimum Stock"), 5),
            Status = extractString(obj, listOf("Status", "status"), "ACTIVE").uppercase().let { if (it == "INACTIVE") "INACTIVE" else "ACTIVE" },
            Image_URL = normalizeProductImageUrl(extractString(obj, listOf("Image_URL", "imageUrl", "image_url", "Image URL")))
        )
    }

    private val mechanicProductDeserializer = JsonDeserializer { json, _, _ ->
        val obj = json?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
        val pid = extractString(obj, listOf("productId", "Product_ID", "product_id", "Product ID"))
        val sku = extractString(obj, listOf("sku", "SKU"))
        val name = extractString(obj, listOf("productName", "Product_Name", "product_name", "Product Name"), pid.ifBlank { sku })
        val mechPrice = extractPrice(obj, listOf("mechanicPrice", "mechanic_price", "Mechanic_Price", "Mechanic Price", "workshop_price", "workshopPrice"))
        val stock = extractStock(obj, listOf("currentStock", "current_stock", "Current_Stock", "Current Stock"))
        val missingFlag = obj.get("mechanicPriceMissing")?.takeIf { it.isJsonPrimitive }?.asBoolean
            ?: obj.get("mechanic_price_missing")?.takeIf { it.isJsonPrimitive }?.asBoolean
            ?: (mechPrice <= 0.0)
        MechanicProduct(
            productId = pid,
            productName = name,
            sku = sku,
            category = extractString(obj, listOf("category", "Category"), "General"),
            mrp = extractPrice(obj, listOf("mrp", "MRP", "Max_Retail_Price", "max_retail_price")),
            retailPrice = extractPrice(obj, listOf("retailPrice", "retail_price", "Retail_Price", "Retail Price")),
            mechanicPrice = mechPrice,
            mechanicPriceMissing = missingFlag,
            currentStock = stock,
            availabilityStatus = extractString(obj, listOf("availabilityStatus", "Stock_Availability", "availability_status"), if (stock > 0) "In Stock" else "Out of Stock"),
            imageUrl = normalizeProductImageUrl(extractString(obj, listOf("imageUrl", "Image_URL", "image_url", "Image URL")))
        )
    }

    private val customerProductDeserializer = JsonDeserializer { json, _, _ ->
        val obj = json?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
        val pid = extractString(obj, listOf("productId", "Product_ID", "product_id", "Product ID"))
        val sku = extractString(obj, listOf("sku", "SKU"))
        val name = extractString(obj, listOf("productName", "Product_Name", "product_name", "Product Name"), pid.ifBlank { sku })
        val qty = extractStock(obj, listOf("availableQty", "Current_Stock", "currentStock", "current_stock", "available_qty"))
        CustomerProduct(
            productId = pid,
            productName = name,
            sku = sku,
            category = extractString(obj, listOf("category", "Category"), "General"),
            mrp = extractPrice(obj, listOf("mrp", "MRP", "Max_Retail_Price", "max_retail_price")),
            retailPrice = extractPrice(obj, listOf("retailPrice", "retail_price", "Retail_Price", "Retail Price")),
            availableQty = qty,
            availabilityStatus = extractString(obj, listOf("availabilityStatus", "Stock_Availability", "availability_status"), if (qty > 0) "In Stock" else "Out of Stock"),
            imageUrl = normalizeProductImageUrl(extractString(obj, listOf("imageUrl", "Image_URL", "image_url", "Image URL")))
        )
    }

    private val gson: Gson = GsonBuilder()
        .registerTypeAdapter(Double::class.java, lenientDoubleDeserializer)
        .registerTypeAdapter(java.lang.Double::class.java, lenientDoubleDeserializer)
        .registerTypeAdapter(Int::class.java, lenientIntDeserializer)
        .registerTypeAdapter(Integer::class.java, lenientIntDeserializer)
        .registerTypeAdapter(OwnerProduct::class.java, ownerProductDeserializer)
        .registerTypeAdapter(MechanicProduct::class.java, mechanicProductDeserializer)
        .registerTypeAdapter(CustomerProduct::class.java, customerProductDeserializer)
        .create()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(25, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    // In-memory session token (never persisted in plaintext logs or exported files)
    @Volatile
    var currentSession: UserSession? = null
        private set

    fun clearSession() {
        currentSession = null
    }

    private suspend fun postAction(payload: Map<String, Any?>): JsonObject = withContext(Dispatchers.IO) {
        val url = BuildConfig.APPS_SCRIPT_URL.trim()
        require(
            url.startsWith("https://script.google.com/") &&
                url.endsWith("/exec") &&
                !url.contains("REPLACE_WITH_YOUR_DEPLOYMENT_ID")
        ) {
            "Configure valid Apps Script /exec APPS_SCRIPT_URL in local.properties before running."
        }
        val bodyMap = payload.toMutableMap()
        bodyMap.putIfAbsent("apiVersion", BuildConfig.API_VERSION)
        currentSession?.token?.let { bodyMap.putIfAbsent("token", it) }

        val req = Request.Builder()
            .url(url)
            .post(gson.toJson(bodyMap).toRequestBody(jsonMedia))
            .build()

        client.newCall(req).execute().use { resp ->
            val raw = resp.body?.string() ?: "{}"
            val json = try {
                gson.fromJson(raw, JsonObject::class.java)
            } catch (_: Exception) {
                throw IllegalStateException("Unexpected non-JSON response (${resp.code}) from Apps Script API.")
            }
            val okEl = json?.get("ok")?.takeIf { it.isJsonPrimitive }?.asJsonPrimitive
            val successEl = json?.get("success")?.takeIf { it.isJsonPrimitive }?.asJsonPrimitive
            val isOk = json != null && (
                (okEl != null && (if (okEl.isBoolean) okEl.asBoolean else okEl.asString.equals("true", ignoreCase = true))) ||
                    (successEl != null && (if (successEl.isBoolean) successEl.asBoolean else successEl.asString.equals("true", ignoreCase = true)))
                )
            if (!isOk) {
                val msg = json?.get("error")?.takeIf { it.isJsonPrimitive }?.asString
                    ?: "Server error (${resp.code})"
                throw IllegalStateException(msg)
            }
            json!!
        }
    }

    suspend fun isOwnerConfigured(): Boolean {
        val json = postAction(mapOf("action" to "authStatus"))
        return json.get("ownerConfigured")?.takeIf { !it.isJsonNull && it.isJsonPrimitive }?.asBoolean ?: false
    }

    suspend fun claimOwner(username: String, fullName: String, phone: String, password: String): UserSession {
        val json = postAction(
            mapOf(
                "action" to "claimOwner",
                "username" to username,
                "fullName" to fullName,
                "phone" to phone,
                "password" to password
            )
        )
        return parseSession(json)
    }

    private fun extractTokenRole(token: String): String {
        return try {
            val payloadPart = token.substringBefore('.').trim()
            if (payloadPart.isEmpty()) return ""
            val decodedBytes = android.util.Base64.decode(
                payloadPart,
                android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING
            )
            val obj = gson.fromJson(String(decodedBytes, Charsets.UTF_8), JsonObject::class.java)
            (obj?.get("r") ?: obj?.get("role") ?: obj?.get("Role"))
                ?.takeIf { it.isJsonPrimitive }
                ?.asString
                ?.trim()
                ?.uppercase()
                ?: ""
        } catch (_: Exception) {
            ""
        }
    }

    suspend fun login(username: String, password: String, expectedRole: String): UserSession {
        val isMechanicLogin = expectedRole.equals("MECHANIC", ignoreCase = true)
        val json = try {
            postAction(
                mapOf(
                    "action" to if (isMechanicLogin) "mechanicLogin" else "login",
                    "username" to username,
                    "password" to password,
                    "expectedRole" to expectedRole,
                    "skipProducts" to true
                )
            )
        } catch (err: IllegalStateException) {
            val msg = err.message.orEmpty()
            if (isMechanicLogin && (msg.contains("Invalid API action", ignoreCase = true) || msg.contains("unknown action", ignoreCase = true))) {
                postAction(
                    mapOf(
                        "action" to "login",
                        "username" to username,
                        "password" to password,
                        "expectedRole" to "MECHANIC",
                        "skipProducts" to true
                    )
                )
            } else {
                throw err
            }
        }
        return parseSession(json, expectedRole)
    }

    suspend fun verifySession(expectedRole: String? = currentSession?.role): Boolean {
        val session = currentSession ?: return false
        return try {
            val payload = mutableMapOf<String, Any?>("action" to "verifySession")
            if (!expectedRole.isNullOrBlank()) {
                payload["expectedRole"] = expectedRole.uppercase()
            }
            val json = postAction(payload)
            val valid = json.get("valid")?.takeIf { it.isJsonPrimitive }?.asBoolean ?: true
            if (!valid) {
                clearSession()
                return false
            }
            if (expectedRole.equals("MECHANIC", ignoreCase = true) &&
                (session.role.equals("OWNER", ignoreCase = true) || extractTokenRole(session.token) == "OWNER")
            ) {
                clearSession()
                return false
            }
            true
        } catch (err: IllegalStateException) {
            val msg = err.message.orEmpty()
            if (msg.contains("Invalid API action", ignoreCase = true) || msg.contains("unknown action", ignoreCase = true)) {
                return !expectedRole.equals("MECHANIC", ignoreCase = true) ||
                    (session.role.equals("MECHANIC", ignoreCase = true) && extractTokenRole(session.token) != "OWNER")
            }
            if (msg.contains("unauthorized", ignoreCase = true) ||
                msg.contains("expired", ignoreCase = true) ||
                msg.contains("inactive", ignoreCase = true) ||
                msg.contains("mismatch", ignoreCase = true)
            ) {
                clearSession()
                return false
            }
            true
        }
    }

    private fun parseSession(json: JsonObject, expectedRole: String? = null): UserSession {
        val token = extractString(json, listOf("token", "sessionToken", "accessToken"))
        require(token.isNotBlank()) { "Authentication response did not include a session token." }
        val userObj = json.getAsJsonObject("user")
            ?: throw IllegalStateException("Authentication response missing user details.")
        val resolvedRole = extractString(userObj, listOf("role", "Role"), expectedRole ?: "").uppercase()
        val tokenRole = extractTokenRole(token)

        if (expectedRole.equals("MECHANIC", ignoreCase = true)) {
            if (resolvedRole != "MECHANIC" || tokenRole == "OWNER") {
                clearSession()
                throw IllegalStateException("Mechanic sessions cannot use Owner accounts or Owner tokens.")
            }
        } else if (!expectedRole.isNullOrBlank() && resolvedRole.isNotEmpty() && !resolvedRole.equals(expectedRole, ignoreCase = true)) {
            clearSession()
            throw IllegalStateException("Access denied. Only $expectedRole accounts can sign in here.")
        }

        val session = UserSession(
            token = token,
            userId = extractString(userObj, listOf("userId", "User_ID", "id")),
            username = extractString(userObj, listOf("username", "Username")),
            fullName = extractString(userObj, listOf("fullName", "Full_Name"), extractString(userObj, listOf("username", "Username"))),
            role = resolvedRole
        )
        currentSession = session
        return session
    }

    suspend fun getCustomerProducts(
        query: String = "",
        category: String = "all",
        bypassCache: Boolean = false
    ): List<CustomerProduct> {
        val payload = mutableMapOf<String, Any?>(
            "action" to "getCustomerProducts",
            "query" to query,
            "category" to category
        )
        if (bypassCache) payload["bypassCache"] = true
        val json = postAction(payload)
        val arr = json.getAsJsonArray("products") ?: return emptyList()
        val type = object : TypeToken<List<CustomerProduct>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getMechanicProducts(
        query: String = "",
        category: String = "all",
        bypassCache: Boolean = false
    ): List<MechanicProduct> {
        val session = currentSession
            ?: throw IllegalStateException("Google Sheets Mechanic session is not active. Please sign in.")
        if (!session.role.equals("MECHANIC", ignoreCase = true) || extractTokenRole(session.token) == "OWNER") {
            throw IllegalStateException("Mechanic sessions cannot use Owner tokens. Sign in with a Mechanic account.")
        }
        val payload = mutableMapOf<String, Any?>(
            "action" to "getMechanicProducts",
            "query" to query,
            "category" to category
        )
        if (bypassCache) payload["bypassCache"] = true
        val json = try {
            postAction(payload)
        } catch (err: IllegalStateException) {
            val msg = err.message.orEmpty()
            if (msg.contains("Invalid API action", ignoreCase = true) || msg.contains("unknown action", ignoreCase = true)) {
                payload["action"] = "products"
                postAction(payload)
            } else {
                throw err
            }
        }
        val arr = json.getAsJsonArray("products") ?: return emptyList()
        val type = object : TypeToken<List<MechanicProduct>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getOwnerDashboard(
        summaryOnly: Boolean = false,
        omitImages: Boolean = false,
        bypassCache: Boolean = false
    ): Pair<DashboardSummary, List<OwnerProduct>> {
        val payload = mutableMapOf<String, Any?>(
            "action" to "getOwnerDashboard",
            "summaryOnly" to summaryOnly,
            "omitImages" to omitImages
        )
        if (bypassCache) payload["bypassCache"] = true
        val json = postAction(payload)
        val summaryObj = json.get("summary")?.takeIf { it.isJsonObject }?.asJsonObject
        val summary = if (summaryObj != null) {
            gson.fromJson(summaryObj, DashboardSummary::class.java) ?: DashboardSummary()
        } else {
            DashboardSummary()
        }
        val arr = json.get("lowStockProducts")?.takeIf { it.isJsonArray }?.asJsonArray
            ?: json.get("low_stock_products")?.takeIf { it.isJsonArray }?.asJsonArray
        val type = object : TypeToken<List<OwnerProduct>>() {}.type
        val lowStock: List<OwnerProduct> = if (arr != null) gson.fromJson(arr, type) ?: emptyList() else emptyList()
        return summary to lowStock
    }

    suspend fun getOwnerProducts(
        page: Int? = null,
        limit: Int? = null,
        omitImages: Boolean = false,
        bypassCache: Boolean = false
    ): List<OwnerProduct> {
        val payload = mutableMapOf<String, Any?>("action" to "getOwnerProducts")
        if (page != null && page >= 1) payload["page"] = page
        if (limit != null && limit > 0) payload["limit"] = limit
        if (omitImages) payload["omitImages"] = true
        if (bypassCache) payload["bypassCache"] = true
        val json = postAction(payload)
        val arr = json.get("products")?.takeIf { it.isJsonArray }?.asJsonArray
            ?: json.get("items")?.takeIf { it.isJsonArray }?.asJsonArray
            ?: json.get("data")?.takeIf { it.isJsonArray }?.asJsonArray
            ?: return emptyList()
        val type = object : TypeToken<List<OwnerProduct>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun saveProduct(product: OwnerProduct): OwnerProduct {
        val productPayload = mapOf(
            "Product_ID" to product.Product_ID,
            "productId" to product.Product_ID,
            "product_id" to product.Product_ID,
            "Product_Name" to product.Product_Name,
            "productName" to product.Product_Name,
            "product_name" to product.Product_Name,
            "SKU" to product.SKU,
            "sku" to product.SKU,
            "Category" to product.Category,
            "category" to product.Category,
            "Brand" to product.Brand,
            "brand" to product.Brand,
            "MRP" to product.MRP,
            "mrp" to product.MRP,
            "Retail_Price" to product.Retail_Price,
            "retailPrice" to product.Retail_Price,
            "retail_price" to product.Retail_Price,
            "Mechanic_Price" to product.Mechanic_Price,
            "mechanicPrice" to product.Mechanic_Price,
            "mechanic_price" to product.Mechanic_Price,
            "Purchase_Price" to product.Purchase_Price,
            "purchasePrice" to product.Purchase_Price,
            "purchase_price" to product.Purchase_Price,
            "Current_Stock" to product.Current_Stock,
            "currentStock" to product.Current_Stock,
            "current_stock" to product.Current_Stock,
            "Minimum_Stock" to product.Minimum_Stock,
            "minimumStock" to product.Minimum_Stock,
            "minimum_stock" to product.Minimum_Stock,
            "Status" to product.Status,
            "status" to product.Status,
            "Image_URL" to product.Image_URL,
            "imageUrl" to product.Image_URL,
            "image_url" to product.Image_URL
        )
        val json = postAction(mapOf("action" to "saveProduct", "product" to productPayload))
        val savedObj = json.getAsJsonObject("product")
        return if (savedObj != null) {
            gson.fromJson(savedObj, OwnerProduct::class.java) ?: product
        } else {
            product
        }
    }

    suspend fun updateProduct(product: OwnerProduct): OwnerProduct = saveProduct(product)

    suspend fun uploadProductImage(
        productId: String,
        sku: String = "",
        fileName: String,
        mimeType: String,
        imageBase64: String,
        updateSheet: Boolean = true
    ): UploadProductImageResult {
        val payload = mutableMapOf<String, Any?>(
            "action" to "uploadProductImage",
            "productId" to productId,
            "sku" to sku,
            "fileName" to fileName,
            "mimeType" to mimeType,
            "imageBase64" to imageBase64,
            "updateSheet" to updateSheet
        )
        val json = postAction(payload)
        val rawUrl = json.get("imageUrl")?.takeIf { it.isJsonPrimitive }?.asString.orEmpty()
        return UploadProductImageResult(
            imageUrl = normalizeProductImageUrl(rawUrl),
            fileName = json.get("fileName")?.takeIf { it.isJsonPrimitive }?.asString ?: fileName,
            driveFileId = (json.get("driveFileId") ?: json.get("fileId"))?.takeIf { it.isJsonPrimitive }?.asString.orEmpty(),
            folderName = json.get("folderName")?.takeIf { it.isJsonPrimitive }?.asString ?: "KMS_PRODUCT_IMAGES",
            sheetUpdated = json.get("sheetUpdated")?.takeIf { it.isJsonPrimitive }?.asBoolean ?: false
        )
    }

    suspend fun uploadProductImage(fileName: String, mimeType: String, imageBase64: String): String {
        return uploadProductImage(
            productId = "",
            sku = "",
            fileName = fileName,
            mimeType = mimeType,
            imageBase64 = imageBase64,
            updateSheet = false
        ).imageUrl
    }

    suspend fun deleteProduct(productId: String) {
        postAction(mapOf("action" to "deleteProduct", "productId" to productId))
    }

    suspend fun recordPurchase(
        productId: String,
        quantity: Int,
        purchasePrice: Double,
        supplierName: String,
        invoiceNo: String,
        notes: String = ""
    ) {
        postAction(
            mapOf(
                "action" to "recordPurchase",
                "productId" to productId,
                "quantity" to quantity,
                "purchasePrice" to purchasePrice,
                "supplierName" to supplierName,
                "invoiceNo" to invoiceNo,
                "notes" to notes
            )
        )
    }

    suspend fun recordSale(
        buyerType: String,
        buyerName: String,
        paymentMode: String,
        items: List<SaleLineInput>
    ) {
        postAction(
            mapOf(
                "action" to "recordSale",
                "buyerType" to buyerType,
                "buyerName" to buyerName,
                "paymentMode" to paymentMode,
                "items" to items
            )
        )
    }

    suspend fun getPurchases(): List<PurchaseRecord> {
        val json = postAction(mapOf("action" to "getPurchases"))
        val arr = json.getAsJsonArray("purchases") ?: return emptyList()
        val type = object : TypeToken<List<PurchaseRecord>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getSales(): List<SaleRecord> {
        val json = postAction(mapOf("action" to "getSales"))
        val arr = json.getAsJsonArray("sales") ?: return emptyList()
        val type = object : TypeToken<List<SaleRecord>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getStockMovements(): List<StockMovement> {
        val json = postAction(mapOf("action" to "getStockMovements"))
        val arr = json.getAsJsonArray("movements") ?: return emptyList()
        val type = object : TypeToken<List<StockMovement>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun getUsers(): List<AppUser> {
        val json = postAction(mapOf("action" to "getUsers"))
        val arr = json.getAsJsonArray("users") ?: return emptyList()
        val type = object : TypeToken<List<AppUser>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun createMechanic(username: String, fullName: String, phone: String, password: String) {
        postAction(
            mapOf(
                "action" to "saveUser",
                "username" to username,
                "fullName" to fullName,
                "phone" to phone,
                "password" to password,
                "role" to "MECHANIC"
            )
        )
    }

    suspend fun getOrders(): List<OrderRecord> {
        val json = postAction(mapOf("action" to "getOrders"))
        val arr = json.get("orders")?.takeIf { it.isJsonArray }?.asJsonArray ?: return emptyList()
        val type = object : TypeToken<List<OrderRecord>>() {}.type
        return gson.fromJson(arr, type) ?: emptyList()
    }

    suspend fun updateOrderStatus(orderId: String, status: String) {
        postAction(
            mapOf(
                "action" to "updateOrderStatus",
                "orderId" to orderId,
                "status" to status
            )
        )
    }
}
