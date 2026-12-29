package com.cove.chat.bots

import com.cove.chat.bots.BotLogic.Parsed
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CommandLabelsTest {
    /** The cases the server and both clients share (`docs/command-label-cases.json`). */
    @Test fun followsTheSharedCases() {
        val file = generateSequence(File("").absoluteFile) { it.parentFile }
            .map { File(it, "docs/command-label-cases.json") }.first { it.isFile }
        val cases = Json.parseToJsonElement(file.readText()).jsonObject
        val fold = cases.getValue("fold").jsonArray.map { it.jsonObject }
        val valid = cases.getValue("valid").jsonArray.map { it.jsonPrimitive.content }
        val invalid = cases.getValue("invalid").jsonArray.map { it.jsonPrimitive.content }
        assertTrue(fold.isNotEmpty() && valid.isNotEmpty() && invalid.isNotEmpty())
        fold.forEach { assertEquals(it.getValue("out").jsonPrimitive.content, BotLogic.foldCommand(it.getValue("in").jsonPrimitive.content)) }
        assertEquals(emptyList<String>(), valid.filterNot(BotLogic::isLabelName))
        assertEquals(emptyList<String>(), invalid.filter(BotLogic::isLabelName))
    }

    private fun cmd(name: String, labels: String? = null, bot: String = "ops") =
        ChannelCommand("$bot-id", bot, name, "$name description", labels = labels?.let(Json::parseToJsonElement))

    private val task = cmd("task", """{"fa":{"name":"کار","description":"یک کار تازه"},"ru":{"name":"Задача"}}""")
    private val walk = cmd("walk", """{"fa":{"name":"می‌روم"}}""")
    private val cmds = listOf(task, walk)

    private fun found(text: String, list: List<ChannelCommand> = cmds) =
        (BotLogic.parseSlashInput(text, list, "fa") as? Parsed.Ok)?.command?.name

    @Test fun showsTheLabelOfTheAppLanguage() {
        assertEquals("کار" to "یک کار تازه", BotLogic.labelName(task, "fa") to BotLogic.labelDescription(task, "fa"))
        assertEquals("Задача" to "task description", BotLogic.labelName(task, "ru") to BotLogic.labelDescription(task, "ru"))
        assertEquals("task" to "task description", BotLogic.labelName(task, "tr") to BotLogic.labelDescription(task, "tr"))
        assertEquals("/کار", BotLogic.usageLine(task, "fa"))
    }

    @Test fun suggestsWhileTyping() {
        assertEquals("کا", BotLogic.slashQuery("/کا"))
        assertEquals("می‌", BotLogic.slashQuery("/می‌"))
        for (q in listOf("کا", "كا", "ta", "зада")) assertEquals(listOf(task), BotLogic.filterCommands(cmds, q, "fa"))
        assertEquals(listOf(walk), BotLogic.filterCommands(cmds, "میرو", "en"))
    }

    @Test fun parsesBothNamesAndExactNameWins() {
        for (text in listOf("/task متن", "/کار متن", "/كار", "/ЗАДАЧА", "/کار@ops")) {
            val withNote = cmds.map { it.copy(options = listOf(CommandOption("note"))) }
            assertEquals(text, "task", found(text, withNote))
        }
        assertEquals("walk", found("/میروم"))
        assertEquals(null, found("/کار@nobody"))
        assertEquals("walk", found("/walk", listOf(cmd("task", """{"en":{"name":"walk"}}"""), walk)))
    }

    @Test fun leavesUnknownWordsAndUnlabelledCommandsAlone() {
        assertEquals(Parsed.None, BotLogic.parseSlashInput("/ناشناس متن", cmds, "fa"))
        assertEquals(Parsed.None, BotLogic.parseSlashInput("/کار", listOf(cmd("task")), "fa"))
        assertEquals("task", found("/task", listOf(cmd("task"))))
    }

    @Test fun insertsTheShownName() {
        assertEquals("/کار ", BotLogic.commandInsertText(task, cmds, "fa"))
        val other = cmd("work", """{"ar":{"name":"كار"}}""", "hr")
        assertEquals("/کار@ops ", BotLogic.commandInsertText(task, cmds + other, "fa"))
        val shadowed = cmd("task", """{"fa":{"name":"walk"}}""")
        assertEquals("/task ", BotLogic.commandInsertText(shadowed, listOf(shadowed, walk), "fa"))
    }

    @Test fun ignoresMalformedLabels() {
        for (labels in listOf("\"x\"", "5", "null", """{"fa":null}""", """{"fa":{"name":7,"description":{}}}""", """{"fa":{"name":"a b"}}""")) {
            val bad = cmd("task", labels)
            assertEquals("task" to "task description", BotLogic.labelName(bad, "fa") to BotLogic.labelDescription(bad, "fa"))
            assertEquals(listOf(bad), BotLogic.filterCommands(listOf(bad), "ta", "fa"))
            assertEquals("task", found("/task", listOf(bad)))
        }
    }
}
